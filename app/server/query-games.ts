/*
Elo rating for a Chess Club
Copyright (C) 2023 - 2026  Lluís Alemany Puig

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published
by the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.

Full source code of elo-chess-tracker:
	https://github.com/lluisalemanypuig/elo-chess-tracker

Contact:
	Lluís Alemany Puig
	https://github.com/lluisalemanypuig
*/

import {
	QueryGamesListAllInput,
	QueryGamesListOutput,
	QueryGamesListOutputSingle,
	QueryGamesListOwnInput,
} from '@common/api/schemas/query-games';
import { TimeControlId } from '@common/models/time-control';
import { isNotDefined } from '@common/utils/is-defined';
import {
	DateMajor,
	dateFullToMajor,
	isDateMajorInInterval,
	logNow,
} from '@common/utils/time';
import { GamesSource, getGameWindow } from '@server/managers/game-windows';
import { RatingSystemManager } from '@server/managers/rating-system-manager';
import {
	canUserDeleteGame,
	canUserEditGame,
	canUserSeeGame,
} from '@server/managers/user-relationships';
import { UsersManager } from '@server/managers/users-manager';
import { InternalError } from '@server/models/error-types/internal-error';
import { PublicError } from '@server/models/error-types/public-error';
import { Game } from '@server/models/game';
import { GameWindowCriteria, GamesListType } from '@server/models/game-window';
import { GameNumber, User, UserSession } from '@server/models/user';
import { searchByKey } from '@server/utils/searching';
import Debug from 'debug';

const debug = Debug('ELO_CHESS_TRACKER:serverQueryGames');

function increment(g: Game) {
	const [whiteAfter, blackAfter] =
		RatingSystemManager.getInstance().applyRatingFunction(g);
	return {
		whiteIncrement: Math.round(whiteAfter.rating - g.whiteRating.rating),
		blackIncrement: Math.round(blackAfter.rating - g.blackRating.rating),
	};
}

function gameToOutput(user: User, g: Game): QueryGamesListOutputSingle {
	const manager = UsersManager.getInstance();
	const inc = increment(g);

	const result = ((): string => {
		if (g.result === 'white_wins') {
			return '1 - 0';
		}
		if (g.result === 'black_wins') {
			return '0 - 1';
		}
		return '1/2 - 1/2';
	})();

	const white = manager.getAllUserDataByPrivateId(g.white);
	if (isNotDefined(white)) {
		debug(logNow(), `User with username '${g.white}' could not be found.`);
		throw new InternalError(
			`User with username '${g.white}' could not be found.`,
		);
	}
	const black = manager.getAllUserDataByPrivateId(g.black);
	if (isNotDefined(black)) {
		debug(logNow(), `User with username '${g.black}' could not be found.`);
		throw new InternalError(
			`User with username '${g.black}' could not be found.`,
		);
	}

	const isEditable: boolean = canUserEditGame(user, white.user, black.user);
	const isDeleteable: boolean = canUserDeleteGame(user, white.user, black.user);

	return {
		id: g.id,
		title: g.title,
		white: white.user.getFullName(),
		black: black.user.getFullName(),
		result: result,
		timeControlName: g.timeControlName,
		date: g.whenPlayed,
		whiteRating: Math.round(g.whiteRating.rating),
		blackRating: Math.round(g.blackRating.rating),
		whiteIncrement: inc.whiteIncrement,
		blackIncrement: inc.blackIncrement,
		editable: isEditable,
		deleteable: isDeleteable,
	};
}

function timeControlIdsOf(timeControlId: TimeControlId): TimeControlId[] {
	if (timeControlId !== '') {
		return [timeControlId];
	}
	return RatingSystemManager.getInstance().getUniqueTimeControlsIds();
}

function gamesSourceOwn(user: User, criteria: GameWindowCriteria): GamesSource {
	const { startDate, endDate } = criteria;
	return {
		timeControlIds: timeControlIdsOf(criteria.timeControlId),
		isRecordRelevant: (timeControlId: TimeControlId, record: DateMajor) => {
			const gameRecordList = user.getGames(timeControlId);
			return (
				isDateMajorInInterval(record, startDate, endDate) &&
				searchByKey(gameRecordList, (r: GameNumber): number => {
					return record.localeCompare(r.record);
				}) !== -1
			);
		},
		isGameRelevant: (g: Game) => {
			return (
				isDateMajorInInterval(
					dateFullToMajor(g.whenPlayed),
					startDate,
					endDate,
				) && g.isUserInvolved(user.username)
			);
		},
		toRow: (g: Game) => gameToOutput(user, g),
	};
}

function gamesSourceAll(user: User, criteria: GameWindowCriteria): GamesSource {
	const { startDate, endDate } = criteria;
	const manager = UsersManager.getInstance();
	return {
		timeControlIds: timeControlIdsOf(criteria.timeControlId),
		isRecordRelevant: (_: TimeControlId, record: DateMajor) => {
			return isDateMajorInInterval(record, startDate, endDate);
		},
		isGameRelevant: (g: Game) => {
			if (
				!isDateMajorInInterval(
					dateFullToMajor(g.whenPlayed),
					startDate,
					endDate,
				)
			) {
				return false;
			}
			const white = manager.getAllUserDataByPrivateId(g.white);
			if (isNotDefined(white)) {
				debug(logNow(), `User with username '${g.white}' could not be found.`);
				throw new InternalError(
					`User with username '${g.white}' could not be found.`,
				);
			}
			const black = manager.getAllUserDataByPrivateId(g.black);
			if (isNotDefined(black)) {
				debug(logNow(), `User with username '${g.black}' could not be found.`);
				throw new InternalError(
					`User with username '${g.black}' could not be found.`,
				);
			}
			return canUserSeeGame(user, white.user, black.user);
		},
		toRow: (g: Game) => gameToOutput(user, g),
	};
}

function queryGamesList(
	listType: GamesListType,
	{ user, session }: UserSession,
	input: QueryGamesListOwnInput | QueryGamesListAllInput,
): QueryGamesListOutput {
	const criteria: GameWindowCriteria = {
		listType,
		timeControlId: input.timeControlId,
		startDate: input.startDate,
		endDate: input.endDate,
		windowSize: input.windowSize,
	};
	const source =
		listType === 'own'
			? gamesSourceOwn(user, criteria)
			: gamesSourceAll(user, criteria);

	const { window, offset } = getGameWindow(
		session,
		criteria,
		source,
		input.offset,
		input.reset,
	);

	const first = offset - window.serverStartIndex;
	const games = window.games
		.slice(first, first + input.windowSize)
		.map((g) => g.game);

	debug(logNow(), `Returning '${games.length}' games from offset '${offset}'`);

	return {
		games,
		offset,
		windowSize: input.windowSize,
		hasPrevious: offset > 0,
		hasNext:
			offset + input.windowSize <
				window.serverStartIndex + window.games.length || window.hasMoreOlder,
	};
}

export async function getQueryGameListOwn(
	userSession: UserSession,
	input: QueryGamesListOwnInput,
) {
	debug(logNow(), 'function getQueryGameListOwn...');

	return queryGamesList('own', userSession, input);
}

export async function getQueryGameListAll(
	userSession: UserSession,
	input: QueryGamesListAllInput,
) {
	debug(logNow(), 'function getQueryGameListAll...');

	if (!userSession.user.canDo('SEE_GAMES')) {
		throw new PublicError(
			'You cannot see the entire list of games in the web.',
		);
	}

	return queryGamesList('all', userSession, input);
}
