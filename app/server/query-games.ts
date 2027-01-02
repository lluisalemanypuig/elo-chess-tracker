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
	DateMajorBound,
	dateFullToMajor,
	isDateMajorInInterval,
	isDateMajorIntervalEmpty,
	logNow,
} from '@common/utils/time';
import { gameArrayFromString } from '@server/io/game';
import { EnvironmentManager } from '@server/managers/environment-manager';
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
import { GameNumber, User, UserSession } from '@server/models/user';
import { readDirectory } from '@server/utils/read-directory';
import { searchByKey } from '@server/utils/searching';
import Debug from 'debug';
import fs from 'fs';
import path from 'path';

const debug = Debug('ELO_CHESS_TRACKER:serverQueryGames');

function increment(g: Game) {
	const [whiteAfter, blackAfter] =
		RatingSystemManager.getInstance().applyRatingFunction(g);
	return {
		whiteIncrement: Math.round(whiteAfter.rating - g.whiteRating.rating),
		blackIncrement: Math.round(blackAfter.rating - g.blackRating.rating),
	};
}

function filterGameList(
	user: User,
	timeControlId: TimeControlId,
	startDate: DateMajorBound,
	endDate: DateMajorBound,
	filterGameRecord: Function,
	filterGame: Function,
): QueryGamesListOutputSingle[] {
	let dataToReturn: QueryGamesListOutputSingle[] = [];

	const gamesIdDir =
		EnvironmentManager.getInstance().getDirGamesTimeControl(timeControlId);

	// The files currently existing in the 'gamesDirectory'
	debug(logNow(), `Reading directory '${gamesIdDir}'...`);
	const gameRecordFileList = readDirectory(gamesIdDir);

	debug(logNow(), `    Directory contents: '${gameRecordFileList}'`);

	let manager = UsersManager.getInstance();

	for (let i = gameRecordFileList.length - 1; i >= 0; --i) {
		const gameRecordFile = path.join(gamesIdDir, gameRecordFileList[i]);

		if (
			!isDateMajorInInterval(
				gameRecordFileList[i] as DateMajor,
				startDate,
				endDate,
			) ||
			!filterGameRecord(gameRecordFileList[i])
		) {
			continue;
		}

		// read the games from the file
		debug(logNow(), `    Reading game record '${gameRecordFile}'...`);
		const data = fs.readFileSync(gameRecordFile, 'utf8');
		debug(logNow(), `        Game record '${gameRecordFile}' read.`);
		const gameSet = gameArrayFromString(data);
		if (isNotDefined(gameSet)) {
			debug(
				logNow(),
				`        Game record '${gameRecordFile}' could not be parsed.`,
			);
			throw new InternalError(
				`Game record '${gameRecordFile}' could not be parsed.`,
			);
		}

		for (let j = gameSet.length - 1; j >= 0; --j) {
			const g = gameSet[j];

			if (
				!isDateMajorInInterval(
					dateFullToMajor(g.whenPlayed),
					startDate,
					endDate,
				) ||
				!filterGame(g)
			) {
				continue;
			}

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
			const isDeleteable: boolean = canUserDeleteGame(
				user,
				white.user,
				black.user,
			);

			dataToReturn.push({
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
			});
		}
	}

	return dataToReturn;
}

export async function getQueryGameListOwn(
	{ user }: UserSession,
	input: QueryGamesListOwnInput,
) {
	debug(logNow(), 'function getQueryGameListOwn...');

	const { timeControlId, startDate, endDate } = input;
	if (isDateMajorIntervalEmpty(startDate, endDate)) {
		return [];
	}

	const filterGameFunction = (g: Game): boolean => {
		return g.isUserInvolved(user.username);
	};

	let dataToReturn: QueryGamesListOutput = [];
	if (timeControlId !== '') {
		dataToReturn = filterGameList(
			user,
			timeControlId,
			startDate,
			endDate,
			(recordId: DateMajor): boolean => {
				const gameRecordList = user.getGames(timeControlId);
				return (
					searchByKey(gameRecordList, (r: GameNumber): number => {
						return recordId.localeCompare(r.record);
					}) !== -1
				);
			},
			filterGameFunction,
		);
	} else {
		const ratings = RatingSystemManager.getInstance();
		for (const tid of ratings.getUniqueTimeControlsIds()) {
			const data = filterGameList(
				user,
				tid,
				startDate,
				endDate,
				(recordId: DateMajor): boolean => {
					const gameRecordList = user.getGames(tid);
					return (
						searchByKey(gameRecordList, (r: GameNumber): number => {
							return recordId.localeCompare(r.record);
						}) !== -1
					);
				},
				filterGameFunction,
			);
			dataToReturn = dataToReturn.concat(data);
		}
	}

	debug(
		logNow(),
		`Found '${dataToReturn.length}' games involving '${user.username}'`,
	);

	return dataToReturn;
}

function mergeByDate(
	v1: QueryGamesListOutputSingle[],
	v2: QueryGamesListOutputSingle[],
): QueryGamesListOutputSingle[] {
	let v3: QueryGamesListOutputSingle[] = [];
	let i: number = 0;
	let j: number = 0;
	while (i < v1.length && j < v2.length) {
		const comp = v1[i].date.localeCompare(v2[j].date);
		if (comp < 0) {
			v3.push(v2[j]);
			++j;
		} else if (comp > 0) {
			v3.push(v1[i]);
			++i;
		} else {
			v3.push(v1[i]);
			v3.push(v2[j]);
			++i;
			++j;
		}
	}
	while (i < v1.length) {
		v3.push(v1[i]);
		++i;
	}
	while (j < v2.length) {
		v3.push(v2[j]);
		++j;
	}
	return v3;
}

export async function getQueryGameListAll(
	{ user }: UserSession,
	input: QueryGamesListAllInput,
) {
	debug(logNow(), 'function getQueryGameListAll...');

	if (!user.canDo('SEE_GAMES')) {
		throw new PublicError(
			'You cannot see the entire list of games in the web.',
		);
	}

	const { timeControlId, startDate, endDate } = input;
	if (isDateMajorIntervalEmpty(startDate, endDate)) {
		return [];
	}

	let manager = UsersManager.getInstance();

	if (timeControlId !== '') {
		return filterGameList(
			user,
			timeControlId,
			startDate,
			endDate,
			(_: DateMajor): boolean => {
				return true;
			},
			(g: Game): boolean => {
				const white = manager.getAllUserDataByPrivateId(g.white);
				if (isNotDefined(white)) {
					debug(
						logNow(),
						`User with username '${g.white}' could not be found.`,
					);
					throw new InternalError(
						`User with username '${g.white}' could not be found.`,
					);
				}
				const black = manager.getAllUserDataByPrivateId(g.black);
				if (isNotDefined(black)) {
					debug(
						logNow(),
						`User with username '${g.black}' could not be found.`,
					);
					throw new InternalError(
						`User with username '${g.black}' could not be found.`,
					);
				}
				return canUserSeeGame(user, white.user, black.user);
			},
		);
	}

	let dataToReturn: QueryGamesListOutputSingle[] = [];
	const ratings = RatingSystemManager.getInstance();
	for (const tid of ratings.getUniqueTimeControlsIds()) {
		const data = filterGameList(
			user,
			tid,
			startDate,
			endDate,
			(_: DateMajor): boolean => {
				return true;
			},
			(g: Game): boolean => {
				const white = manager.getAllUserDataByPrivateId(g.white);
				if (isNotDefined(white)) {
					debug(
						logNow(),
						`User with username '${g.white}' could not be found.`,
					);
					throw new InternalError(
						`User with username '${g.white}' could not be found.`,
					);
				}
				const black = manager.getAllUserDataByPrivateId(g.black);
				if (isNotDefined(black)) {
					debug(
						logNow(),
						`User with username '${g.black}' could not be found.`,
					);
					throw new InternalError(
						`User with username '${g.black}' could not be found.`,
					);
				}
				return canUserSeeGame(user, white.user, black.user);
			},
		);
		dataToReturn = mergeByDate(dataToReturn, data);
	}

	return dataToReturn;
}
