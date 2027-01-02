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
	GamesWindowSize,
	QueryGamesListOutputSingle,
} from '@common/api/schemas/query-games';
import { TimeControlId } from '@common/models/time-control';
import { DateMajorBound } from '@common/utils/time';

export type GamesListType = 'own' | 'all';

/**
 * @brief The filters that define the set of games of a window.
 *
 * Two windows built with equal criteria contain the same games.
 */
export interface GameWindowCriteria {
	listType: GamesListType;
	timeControlId: TimeControlId;
	startDate: DateMajorBound;
	endDate: DateMajorBound;
	windowSize: GamesWindowSize;
}

/**
 * @brief A place in the sequence of games stored in the record files of a
 * time control.
 *
 * Record file number @e file (in the list of record files of the time control,
 * sorted by date) and game number @e index in that record file. Positions are
 * ordered lexicographically, and older games have smaller positions.
 */
export interface GamePosition {
	file: number;
	index: number;
}

/**
 * @brief The games of a time control that belong to a server window.
 *
 * Those are the games at positions in [low, high) that pass the filters of the
 * window. Every game at a position < low is older than the games of the window,
 * and every game at a position >= high is newer than them.
 */
export interface TimeControlRegion {
	timeControlId: TimeControlId;
	// Record files of the time control relevant to the criteria, sorted by date
	records: string[];
	low: GamePosition;
	high: GamePosition;
}

export interface ServerWindowGame {
	game: QueryGamesListOutputSingle;
	timeControlId: TimeControlId;
	position: GamePosition;
}

/**
 * @brief A segment of the list of games stored in the server.
 *
 * The list of games matching the criteria is sorted from most to least recent
 * game. The window stores the games at indices
 * [serverStartIndex, serverStartIndex + games.length) of such list.
 */
export interface ServerGameWindow {
	criteria: GameWindowCriteria;
	// Sorted from most to least recent
	games: ServerWindowGame[];
	serverStartIndex: number;
	// Are there games older than the oldest game in the window?
	hasMoreOlder: boolean;
	regions: TimeControlRegion[];
}
