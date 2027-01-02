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

import { GameIdSchema } from '@common/models/game-id';
import {
	TimeControlIdSchema,
	TimeControlNameSchema,
} from '@common/models/time-control';
import { UserGivenNameSchema } from '@common/models/user-given-name';
import { DateFullSchema, DateMajorBoundSchema } from '@common/utils/time';
import { z } from 'zod';

// Number of games shown at once in the web interface

export const GamesWindowSizes = [10, 20, 50, 100] as const;
export type GamesWindowSize = (typeof GamesWindowSizes)[number];
export const DefaultGamesWindowSize: GamesWindowSize = 10;

// Parameters of GET requests are sent as strings.

const GamesWindowSizeSchema = z
	.enum(['10', '20', '50', '100'])
	.transform((s) => Number(s) as GamesWindowSize);

const GamesOffsetSchema = z
	.string()
	.regex(/^\d{1,9}$/)
	.transform(Number);

const GamesResetSchema = z
	.enum(['true', 'false'])
	.transform((s) => s === 'true');

/**
 * Parameters shared by the queries of the list of games.
 *
 * - startDate and endDate: interval of dates (both inclusive) of the games.
 * The empty string means that the interval has no lower/upper bound.
 * - windowSize: number of games to return.
 * - offset: index of the first game to return, in the list of games sorted
 * from most to least recent.
 * - reset: discard the segment of the list the server stores for the session.
 */
const QueryGamesListInputShape = {
	timeControlId: TimeControlIdSchema,
	startDate: DateMajorBoundSchema.default(''),
	endDate: DateMajorBoundSchema.default(''),
	windowSize: GamesWindowSizeSchema.default(DefaultGamesWindowSize),
	offset: GamesOffsetSchema.default(0),
	reset: GamesResetSchema.default(false),
};

// ROUTES.QUERY_GAME_LIST_OWN

export const QueryGamesListOwnInputSchema = z
	.object(QueryGamesListInputShape)
	.strict();

export type QueryGamesListOwnInput = z.infer<
	typeof QueryGamesListOwnInputSchema
>;

// ROUTES.QUERY_GAME_LIST_ALL

export const QueryGamesListAllInputSchema = z
	.object(QueryGamesListInputShape)
	.strict();

export type QueryGamesListAllInput = z.infer<
	typeof QueryGamesListAllInputSchema
>;
// ROUTES.QUERY_GAME_LIST_OWN + Routes.QUERY_GAME_LIST_ALL

export const QueryGamesListOutputSingleSchema = z
	.object({
		id: GameIdSchema,
		title: z.string(),
		white: UserGivenNameSchema,
		black: UserGivenNameSchema,
		result: z.string(),
		timeControlName: TimeControlNameSchema,
		date: DateFullSchema,
		whiteRating: z.number(),
		blackRating: z.number(),
		whiteIncrement: z.number(),
		blackIncrement: z.number(),
		editable: z.boolean(),
		deleteable: z.boolean(),
	})
	.strict();

export type QueryGamesListOutputSingle = z.infer<
	typeof QueryGamesListOutputSingleSchema
>;

export const QueryGamesListOutputSchema = z
	.object({
		games: z.array(QueryGamesListOutputSingleSchema),
		// index of the first game returned, in the list sorted from most to least recent
		offset: z.number(),
		windowSize: z.number(),
		hasPrevious: z.boolean(),
		hasNext: z.boolean(),
	})
	.strict();

export type QueryGamesListOutput = z.infer<typeof QueryGamesListOutputSchema>;
