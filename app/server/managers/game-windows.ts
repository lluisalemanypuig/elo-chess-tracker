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
import { SessionId } from '@common/models/session-id';
import { TimeControlId } from '@common/models/time-control';
import { isNotDefined } from '@common/utils/is-defined';
import { DateMajor, logNow } from '@common/utils/time';
import { gameArrayFromString } from '@server/io/game';
import { EnvironmentManager } from '@server/managers/environment-manager';
import { GameWindowsManager } from '@server/managers/game-windows-manager';
import { InternalError } from '@server/models/error-types/internal-error';
import { Game } from '@server/models/game';
import {
	GamePosition,
	GameWindowCriteria,
	ServerGameWindow,
	ServerWindowGame,
	TimeControlRegion,
} from '@server/models/game-window';
import { readDirectory } from '@server/utils/read-directory';
import Debug from 'debug';
import fs from 'fs';
import path from 'path';

const debug = Debug('ELO_CHESS_TRACKER:managers/game-windows');

/**
 * @brief What is needed to find the games of a window in the record files.
 */
export interface GamesSource {
	// Time controls whose games are in the list
	timeControlIds: TimeControlId[];
	// Can a record file contain games of the list?
	isRecordRelevant: (
		timeControlId: TimeControlId,
		record: DateMajor,
	) => boolean;
	// Does a game belong to the list?
	isGameRelevant: (game: Game) => boolean;
	// Converts a game into what the client receives
	toRow: (game: Game) => QueryGamesListOutputSingle;
}

/**
 * @brief Maximum number of games stored in a server window.
 * @param windowSize Number of games shown at once to the client.
 */
export function gameWindowCapacity(windowSize: GamesWindowSize): number {
	return 10 * windowSize;
}

/**
 * @brief First index of the server window to use when the client window
 * starts at a given index.
 *
 * The client window is placed in the middle of the server window so that the
 * client can move in both directions before reaching the boundaries.
 */
function serverStartFor(clientOffset: number, capacity: number): number {
	return Math.max(0, clientOffset - Math.floor(capacity / 2));
}

/* ************************************************************************** */
// READING THE RECORD FILES

// Reads the record files of a region, one at a time.
class RecordReader {
	private readonly directory: string;
	private readonly records: string[];
	private cachedRecord: number = -1;
	private cachedGames: Game[] = [];

	constructor(region: TimeControlRegion) {
		this.directory = EnvironmentManager.getInstance().getDirGamesTimeControl(
			region.timeControlId,
		);
		this.records = region.records;
	}

	numRecords(): number {
		return this.records.length;
	}

	read(record: number): Game[] {
		if (record !== this.cachedRecord) {
			const file = path.join(this.directory, this.records[record]);
			debug(logNow(), `    Reading game record '${file}'...`);
			let data: string;
			try {
				data = fs.readFileSync(file, 'utf8');
			} catch (err) {
				if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
					debug(logNow(), `        Game record '${file}' no longer exists.`);
					this.cachedRecord = record;
					this.cachedGames = [];
					return this.cachedGames;
				}
				throw err;
			}
			const games = gameArrayFromString(data);
			if (isNotDefined(games)) {
				debug(logNow(), `        Game record '${file}' could not be parsed.`);
				throw new InternalError(`Game record '${file}' could not be parsed.`);
			}
			this.cachedRecord = record;
			this.cachedGames = games;
		}
		return this.cachedGames;
	}
}

interface Candidate {
	game: Game;
	position: GamePosition;
}

// Walks over the games of a region that are older than a position, from most
// recent to least recent.
class OlderStream {
	private readonly reader: RecordReader;
	private readonly isGameRelevant: (game: Game) => boolean;
	private record: number;
	private index: number;
	private head: Candidate | undefined = undefined;
	private exhausted: boolean = false;

	constructor(
		reader: RecordReader,
		isGameRelevant: (game: Game) => boolean,
		from: GamePosition,
	) {
		this.reader = reader;
		this.isGameRelevant = isGameRelevant;
		if (from.file >= reader.numRecords()) {
			this.record = reader.numRecords();
			this.index = -1;
		} else {
			this.record = from.file;
			this.index = from.index - 1;
		}
	}

	peek(): Candidate | undefined {
		while (isNotDefined(this.head) && !this.exhausted) {
			if (this.index < 0) {
				this.record -= 1;
				if (this.record < 0) {
					this.exhausted = true;
					break;
				}
				this.index = this.reader.read(this.record).length - 1;
				continue;
			}

			const games = this.reader.read(this.record);
			if (this.index >= games.length) {
				this.index = games.length - 1;
				continue;
			}

			const game = games[this.index];
			const position = { file: this.record, index: this.index };
			this.index -= 1;
			if (this.isGameRelevant(game)) {
				this.head = { game, position };
			}
		}
		return this.head;
	}

	pop(): Candidate {
		const head = this.peek();
		if (isNotDefined(head)) {
			throw new InternalError('No more games in the stream.');
		}
		this.head = undefined;
		return head;
	}
}

// Walks over the games of a region that are at or after a position, from least
// recent to most recent.
class NewerStream {
	private readonly reader: RecordReader;
	private readonly isGameRelevant: (game: Game) => boolean;
	private record: number;
	private index: number;
	private head: Candidate | undefined = undefined;
	private exhausted: boolean = false;

	constructor(
		reader: RecordReader,
		isGameRelevant: (game: Game) => boolean,
		from: GamePosition,
	) {
		this.reader = reader;
		this.isGameRelevant = isGameRelevant;
		this.record = from.file;
		this.index = from.index;
	}

	peek(): Candidate | undefined {
		while (isNotDefined(this.head) && !this.exhausted) {
			if (this.record >= this.reader.numRecords()) {
				this.exhausted = true;
				break;
			}

			const games = this.reader.read(this.record);
			if (this.index >= games.length) {
				this.record += 1;
				this.index = 0;
				continue;
			}

			const game = games[this.index];
			const position = { file: this.record, index: this.index };
			this.index += 1;
			if (this.isGameRelevant(game)) {
				this.head = { game, position };
			}
		}
		return this.head;
	}

	pop(): Candidate {
		const head = this.peek();
		if (isNotDefined(head)) {
			throw new InternalError('No more games in the stream.');
		}
		this.head = undefined;
		return head;
	}
}

/* ************************************************************************** */
// MERGING THE TIME CONTROLS

// Index of the stream whose next game is the most recent one. Ties are resolved
// in favour of the stream with the smallest index. Returns -1 if all streams
// are exhausted.
function indexOfMostRecent(streams: OlderStream[]): number {
	let best = -1;
	let bestGame: Game | undefined = undefined;
	for (let i = 0; i < streams.length; ++i) {
		const head = streams[i].peek();
		if (isNotDefined(head)) {
			continue;
		}
		if (isNotDefined(bestGame) || head.game.whenPlayed > bestGame.whenPlayed) {
			best = i;
			bestGame = head.game;
		}
	}
	return best;
}

// Index of the stream whose next game is the least recent one. Ties are
// resolved in favour of the stream with the largest index, so that the games are
// visited in the exact opposite order of @ref indexOfMostRecent. Returns -1 if
// all streams are exhausted.
function indexOfLeastRecent(streams: NewerStream[]): number {
	let best = -1;
	let bestGame: Game | undefined = undefined;
	for (let i = 0; i < streams.length; ++i) {
		const head = streams[i].peek();
		if (isNotDefined(head)) {
			continue;
		}
		if (isNotDefined(bestGame) || head.game.whenPlayed <= bestGame.whenPlayed) {
			best = i;
			bestGame = head.game;
		}
	}
	return best;
}

/* ************************************************************************** */
// BUILDING AND MOVING A SERVER WINDOW

function makeRegions(source: GamesSource): TimeControlRegion[] {
	return source.timeControlIds.map((timeControlId): TimeControlRegion => {
		const directory =
			EnvironmentManager.getInstance().getDirGamesTimeControl(timeControlId);

		debug(logNow(), `Reading directory '${directory}'...`);
		const records = readDirectory(directory).filter((record) =>
			source.isRecordRelevant(timeControlId, record as DateMajor),
		);
		debug(logNow(), `    Relevant game records: '${records}'`);

		const end = { file: records.length, index: 0 };
		return { timeControlId, records, low: end, high: end };
	});
}

function makeOlderStreams(
	regions: TimeControlRegion[],
	source: GamesSource,
): OlderStream[] {
	return regions.map(
		(r) => new OlderStream(new RecordReader(r), source.isGameRelevant, r.low),
	);
}

/**
 * @brief Appends older games to a window until it has @e limit games.
 * @param streams Streams (one per region) from the oldest game of the window.
 * @returns True if there are games older than the last game appended.
 */
function extendOlder(
	streams: OlderStream[],
	regions: TimeControlRegion[],
	source: GamesSource,
	games: ServerWindowGame[],
	limit: number,
): boolean {
	while (games.length < limit) {
		const i = indexOfMostRecent(streams);
		if (i === -1) {
			return false;
		}
		const next = streams[i].pop();
		games.push({
			game: source.toRow(next.game),
			timeControlId: regions[i].timeControlId,
			position: next.position,
		});
		regions[i].low = next.position;
	}
	return indexOfMostRecent(streams) !== -1;
}

/**
 * @brief Finds the @e count games that are newer than a window.
 * @returns The games, sorted from most to least recent. There are fewer than
 * @e count games when there are not enough newer games.
 */
function fetchNewer(
	regions: TimeControlRegion[],
	source: GamesSource,
	count: number,
): ServerWindowGame[] {
	const streams = regions.map(
		(r) => new NewerStream(new RecordReader(r), source.isGameRelevant, r.high),
	);

	const games: ServerWindowGame[] = [];
	while (games.length < count) {
		const i = indexOfLeastRecent(streams);
		if (i === -1) {
			break;
		}
		const next = streams[i].pop();
		games.push({
			game: source.toRow(next.game),
			timeControlId: regions[i].timeControlId,
			position: next.position,
		});
		regions[i].high = {
			file: next.position.file,
			index: next.position.index + 1,
		};
	}
	return games.reverse();
}

/**
 * @brief Builds a server window reading the record files from the most recent
 * game.
 *
 * Skips the first @e serverStartIndex games, and stops reading as soon as the
 * window is full (and it is known whether there are older games).
 */
function buildWindow(
	criteria: GameWindowCriteria,
	source: GamesSource,
	serverStartIndex: number,
): ServerGameWindow {
	const regions = makeRegions(source);
	const streams = makeOlderStreams(regions, source);

	let skipped = 0;
	while (skipped < serverStartIndex) {
		const i = indexOfMostRecent(streams);
		if (i === -1) {
			break;
		}
		const position = streams[i].pop().position;
		regions[i].low = position;
		regions[i].high = position;
		++skipped;
	}

	const games: ServerWindowGame[] = [];
	const hasMoreOlder = extendOlder(
		streams,
		regions,
		source,
		games,
		gameWindowCapacity(criteria.windowSize),
	);

	return {
		criteria,
		games,
		serverStartIndex: skipped,
		hasMoreOlder,
		regions,
	};
}

function regionOf(
	window: ServerGameWindow,
	timeControlId: TimeControlId,
): TimeControlRegion {
	const region = window.regions.find((r) => r.timeControlId === timeControlId);
	if (isNotDefined(region)) {
		throw new InternalError(`Region of '${timeControlId}' was not found.`);
	}
	return region;
}

/**
 * @brief Moves a server window so that it starts at a different index.
 *
 * The games of the old window that are also in the new one are reused; only the
 * missing games are read from the record files.
 */
function moveWindow(
	window: ServerGameWindow,
	source: GamesSource,
	newStart: number,
): ServerGameWindow {
	const capacity = gameWindowCapacity(window.criteria.windowSize);
	const oldStart = window.serverStartIndex;

	if (newStart > oldStart) {
		const numLeaving = newStart - oldStart;
		if (numLeaving >= window.games.length) {
			return buildWindow(window.criteria, source, newStart);
		}

		// The games at the beginning leave the window. In each region, the
		// games at or after the oldest game that leaves are newer than the window.
		for (const leaving of window.games.splice(0, numLeaving)) {
			regionOf(window, leaving.timeControlId).high = leaving.position;
		}
		window.serverStartIndex = newStart;

		const streams = makeOlderStreams(window.regions, source);
		window.hasMoreOlder = extendOlder(
			streams,
			window.regions,
			source,
			window.games,
			capacity,
		);
		return window;
	}

	const numEntering = oldStart - newStart;
	if (numEntering >= capacity) {
		return buildWindow(window.criteria, source, newStart);
	}

	const entering = fetchNewer(window.regions, source, numEntering);
	window.games = entering.concat(window.games);
	// If there were not enough newer games the window starts at the most recent
	// game, which can only happen if games were deleted since it was built.
	window.serverStartIndex =
		entering.length < numEntering ? 0 : oldStart - entering.length;

	// The games at the end leave the window. In each region, the games before
	// the most recent game that leaves are older than the window.
	const leaving = window.games.splice(capacity);
	for (let i = leaving.length - 1; i >= 0; --i) {
		const position = leaving[i].position;
		regionOf(window, leaving[i].timeControlId).low = {
			file: position.file,
			index: position.index + 1,
		};
	}
	window.hasMoreOlder = window.hasMoreOlder || leaving.length > 0;
	return window;
}

function sameCriteria(c1: GameWindowCriteria, c2: GameWindowCriteria): boolean {
	return (
		c1.listType === c2.listType &&
		c1.timeControlId === c2.timeControlId &&
		c1.startDate === c2.startDate &&
		c1.endDate === c2.endDate &&
		c1.windowSize === c2.windowSize
	);
}

/**
 * @brief Gets the server window of a session, containing a range of games.
 *
 * The window stored for the session is reused when the criteria are the same
 * and @e reset is false. Otherwise, a new window is built from the most recent
 * game, and the range of games requested starts at the first game.
 *
 * If the range of games is not inside the window, the window is moved.
 *
 * @param session Session that requests the games.
 * @param criteria Filters of the list of games.
 * @param source Where to find the games.
 * @param offset Index of the first game of the range requested.
 * @param reset Discard the window stored for the session.
 * @returns The window, and the index of the first game of the range (which is
 * 0 when a new window is built).
 */
export function getGameWindow(
	session: SessionId,
	criteria: GameWindowCriteria,
	source: GamesSource,
	offset: number,
	reset: boolean,
): { window: ServerGameWindow; offset: number } {
	const manager = GameWindowsManager.getInstance();

	let window = manager.getWindow(session);
	if (
		reset ||
		isNotDefined(window) ||
		!sameCriteria(window.criteria, criteria)
	) {
		debug(logNow(), `Building a new game window...`);
		window = buildWindow(criteria, source, 0);
		manager.setWindow(session, window);
		return { window, offset: 0 };
	}

	const endOfRange = offset + criteria.windowSize;
	const endOfWindow = window.serverStartIndex + window.games.length;
	if (
		offset >= window.serverStartIndex &&
		(endOfRange <= endOfWindow || !window.hasMoreOlder)
	) {
		debug(logNow(), `Games found in the window.`);
		return { window, offset };
	}

	debug(logNow(), `Moving the game window...`);
	const capacity = gameWindowCapacity(criteria.windowSize);
	window = moveWindow(window, source, serverStartFor(offset, capacity));
	manager.setWindow(session, window);
	return { window, offset: Math.max(offset, window.serverStartIndex) };
}
