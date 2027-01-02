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
	QueryGamesListOutput,
} from '@common/api/schemas/query-games';
import { GameId } from '@common/models/game-id';
import { toPlayerPrivateId } from '@common/models/player-id';
import { SessionId } from '@common/models/session-id';
import {
	TimeControlId,
	toTimeControlId,
	toTimeControlName,
} from '@common/models/time-control';
import { toUserGivenName } from '@common/models/user-given-name';
import { isNotDefined } from '@common/utils/is-defined';
import { DateMajorBound, toDateMajor } from '@common/utils/time';
import { gameDelete } from '@server/managers/games';
import { GameWindowsManager } from '@server/managers/game-windows-manager';
import { clearServer } from '@server/managers/memory/clear';
import { serverInitFromData } from '@server/managers/memory/initialization';
import { RatingSystemManager } from '@server/managers/rating-system-manager';
import {
	sessionIdAdd,
	sessionIdDelete,
	sessionUserDeleteAll,
} from '@server/managers/session';
import { userAddNew } from '@server/managers/users';
import { UsersManager } from '@server/managers/users-manager';
import { GamesListType } from '@server/models/game-window';
import { User, UserSession } from '@server/models/user';
import { getQueryGameListAll, getQueryGameListOwn } from '@server/query-games';
import {
	makeConfiguration,
	runCommand,
	TestError,
	testGameAddNew,
} from '@tests';
import fs from 'fs';

const Classical = toTimeControlId('Classical');
const Classical90p30 = toTimeControlName('Classical (90 + 30)');

const Rapid = toTimeControlId('Rapid');
const Rapid12p5 = toTimeControlName('Rapid (12 + 5)');

const Blitz = toTimeControlId('Blitz');
const Blitz5p3 = toTimeControlName('Blitz (5 + 3)');

const allTimeControls = toTimeControlId('');

const configuration = makeConfiguration({
	timeControls: [
		{ id: Classical, name: Classical90p30 },
		{ id: Rapid, name: Rapid12p5 },
		{ id: Blitz, name: Blitz5p3 },
	],
	permissions: {
		admin: [
			'CREATE_USER',
			'ASSIGN_ROLE',
			'ASSIGN_ROLE_ADMIN',
			'SEE_GAMES',
			'SEE_GAMES_ADMIN',
			'DELETE_GAMES',
			'DELETE_GAMES_ADMIN',
		],
		referee: [],
		teacher: [],
		member: [],
		student: [],
	},
});

let aU: User;
let bU: User;
let cU: User;

let sessionA1: UserSession;
let sessionA2: UserSession;
let sessionB: UserSession;
let sessionC: UserSession;

const a = toPlayerPrivateId('a');
const b = toPlayerPrivateId('b');
const c = toPlayerPrivateId('c');

/* ************************************************************************** */
// THE GAMES
//
// 240 Blitz games, 10 games per day, played between 'a' and 'b'. Every 50th
// game is played between 'a' and 'c'. The Blitz games are titled 'G_1' (most
// recent) ... 'G_240' (least recent). Each Blitz game is stored in the record
// file of the day in which it was played: 24 record files.
//
// 60 Rapid games titled 'R_0', ... 'R_59', played between 'a' and 'b'. The
// game 'R_j' is played at the same time as the Blitz game 4*j (the ones that
// are played at the same time have to be sorted by time control).

const numBlitz = 240;
const numRapid = 60;

interface CreatedGame {
	title: string;
	timeControlId: TimeControlId;
	whenPlayed: string;
	users: string[];
}

const createdGames: CreatedGame[] = [];

function whenPlayedOf(i: number): string {
	const day = new Date(Date.UTC(2024, 0, 1 + Math.floor(i / 10)));
	const hour = `${8 + (i % 10)}`.padStart(2, '0');
	return `${day.toISOString().substring(0, 10)}..${hour}:00:00:000`;
}

function createGame(
	title: string,
	white: User,
	black: User,
	timeControlId: TimeControlId,
	timeControlName: string,
	whenPlayed: string,
) {
	testGameAddNew(
		title,
		white,
		black,
		white.username,
		'2020-02-17..00:00:00:000',
		'draw',
		timeControlId,
		timeControlName,
		whenPlayed,
	);
	createdGames.push({
		title,
		timeControlId,
		whenPlayed,
		users: [white.username, black.username],
	});
}

/* ************************************************************************** */
// THE QUERIES

interface Query {
	listType?: GamesListType;
	timeControlId?: TimeControlId;
	startDate?: string;
	endDate?: string;
	windowSize?: GamesWindowSize;
	offset?: number;
	reset?: boolean;
}

function bound(s: string): DateMajorBound {
	return s === '' ? '' : toDateMajor(s);
}

function query(session: UserSession, q: Query) {
	const input = {
		timeControlId: q.timeControlId ?? allTimeControls,
		startDate: bound(q.startDate ?? ''),
		endDate: bound(q.endDate ?? ''),
		windowSize: q.windowSize ?? 10,
		offset: q.offset ?? 0,
		reset: q.reset ?? false,
	};
	if ((q.listType ?? 'own') === 'own') {
		return getQueryGameListOwn(session, input);
	}
	return getQueryGameListAll(session, input);
}

function titles(output: QueryGamesListOutput): string[] {
	return output.games.map((g) => g.title);
}

const readSpy = jest.spyOn(fs, 'readFileSync');

// Number of record files read while running the function
async function countRecordReads(f: () => Promise<unknown>): Promise<number> {
	readSpy.mockClear();
	await f();
	return readSpy.mock.calls.filter((call) =>
		String(call[0]).split('\\').join('/').includes('/database/games/'),
	).length;
}

// The titles of the games in the list, sorted from most to least recent.
function expectedTitles(
	filter: (g: CreatedGame) => boolean,
	timeControlId: TimeControlId = allTimeControls,
	startDate: string = '',
	endDate: string = '',
): string[] {
	const order = RatingSystemManager.getInstance().getUniqueTimeControlsIds();
	return createdGames
		.filter((g) => timeControlId === '' || g.timeControlId === timeControlId)
		.filter(
			(g) => startDate === '' || startDate <= g.whenPlayed.substring(0, 10),
		)
		.filter((g) => endDate === '' || g.whenPlayed.substring(0, 10) <= endDate)
		.filter(filter)
		.sort((g1, g2) => {
			if (g1.whenPlayed !== g2.whenPlayed) {
				return g1.whenPlayed < g2.whenPlayed ? 1 : -1;
			}
			return order.indexOf(g1.timeControlId) - order.indexOf(g2.timeControlId);
		})
		.map((g) => g.title);
}

const involves = (username: string) => (g: CreatedGame) =>
	g.users.includes(username);
const anyGame = (_: CreatedGame) => true;

function serverWindow(session: SessionId) {
	const window = GameWindowsManager.getInstance().getWindow(session);
	if (isNotDefined(window)) {
		throw new TestError('The session has no game window.');
	}
	return window;
}

/* ************************************************************************** */

describe('Server setup', () => {
	test('Fill an empty server', async () => {
		await runCommand('./tests/initialize-empty.sh');
		expect(() =>
			serverInitFromData('tests/webpage', configuration),
		).not.toThrow();

		const admin = UsersManager.getInstance().getAllUserDataByPrivateId(
			toPlayerPrivateId('admin.default'),
		);
		if (isNotDefined(admin)) {
			throw new TestError('admin default user could not be retrieved');
		}

		aU = userAddNew(admin.user, {
			username: a,
			firstName: toUserGivenName('A'),
			lastName: toUserGivenName('aa'),
			password: 'aaaa',
			roles: ['ADMIN'],
		});
		bU = userAddNew(admin.user, {
			username: b,
			firstName: toUserGivenName('B'),
			lastName: toUserGivenName('bb'),
			password: 'bbbb',
			roles: ['ADMIN'],
		});
		cU = userAddNew(admin.user, {
			username: c,
			firstName: toUserGivenName('C'),
			lastName: toUserGivenName('cc'),
			password: 'cccc',
			roles: ['ADMIN'],
		});

		// 'a' logs in from two devices
		sessionA1 = { user: aU, session: sessionIdAdd(a) };
		sessionA2 = { user: aU, session: sessionIdAdd(a) };
		sessionB = { user: bU, session: sessionIdAdd(b) };
		sessionC = { user: cU, session: sessionIdAdd(c) };
	});

	test('Add games', () => {
		for (let i = 0; i < numBlitz; ++i) {
			const opponent = i % 50 === 0 ? cU : bU;
			const [white, black] = i % 2 === 0 ? [aU, opponent] : [opponent, aU];
			createGame(
				`G_${numBlitz - i}`,
				white,
				black,
				Blitz,
				Blitz5p3,
				whenPlayedOf(i),
			);
		}
		for (let j = 0; j < numRapid; ++j) {
			createGame(`R_${j}`, aU, bU, Rapid, Rapid12p5, whenPlayedOf(4 * j));
		}

		blitzAll = expectedTitles(anyGame, Blitz);
		expect(createdGames.length).toBe(numBlitz + numRapid);
		expect(fs.readdirSync('tests/webpage/database/games/Blitz').length).toBe(
			24,
		);
	});
});

// Checks the pages of a list of games, moving by whole windows and by one game.
async function checkPages(session: UserSession, q: Query, expected: string[]) {
	const size = q.windowSize ?? 10;
	const check = async (offset: number, reset: boolean) => {
		const output = await query(session, { ...q, offset, reset });
		expect(output.offset).toBe(offset);
		expect(output.windowSize).toBe(size);
		expect(titles(output)).toEqual(expected.slice(offset, offset + size));
		expect(output.hasPrevious).toBe(offset > 0);
		expect(output.hasNext).toBe(offset + size < expected.length);
	};

	// forwards, window by window
	await check(0, true);
	for (let offset = size; offset < expected.length; offset += size) {
		await check(offset, false);
	}
	// backwards, window by window
	for (let offset = expected.length - 1; offset >= 0; offset -= size) {
		await check(offset - (offset % size), false);
	}
	// forwards, game by game
	await check(0, true);
	for (let offset = 1; offset < expected.length; ++offset) {
		await check(offset, false);
	}
	// backwards, game by game
	for (let offset = expected.length - 2; offset >= 0; --offset) {
		await check(offset, false);
	}
}

// The titles of the Blitz games, sorted from most to least recent
let blitzAll: string[] = [];

describe('Initial load', () => {
	test('The server has no windows before the first query', () => {
		expect(GameWindowsManager.getInstance().numWindows()).toBe(0);
	});

	test('Window of 10 games: the server window has 100 games', async () => {
		let output;
		const reads = await countRecordReads(async () => {
			output = await query(sessionA1, {
				timeControlId: Blitz,
				reset: true,
			});
		});
		expect(output).toBeDefined();
		const out = output as unknown as QueryGamesListOutput;

		expect(titles(out)).toEqual(blitzAll.slice(0, 10));
		expect(out.offset).toBe(0);
		expect(out.windowSize).toBe(10);
		expect(out.hasPrevious).toBe(false);
		expect(out.hasNext).toBe(true);

		const window = serverWindow(sessionA1.session);
		expect(window.serverStartIndex).toBe(0);
		expect(window.games.length).toBe(100);
		expect(window.hasMoreOlder).toBe(true);
		expect(window.games[0].game.title).toBe('G_1');
		expect(window.games[99].game.title).toBe('G_100');

		// 100 games are 10 record files, and one more file is needed to know
		// that there are older games. The other 13 files are not read.
		expect(reads).toBe(11);
	});

	test('Window of 20 games: the server window has 200 games', async () => {
		const reads = await countRecordReads(async () => {
			await query(sessionA2, {
				timeControlId: Blitz,
				windowSize: 20,
				reset: true,
			});
		});
		const window = serverWindow(sessionA2.session);
		expect(window.games.length).toBe(200);
		expect(window.hasMoreOlder).toBe(true);
		expect(window.games[199].game.title).toBe('G_200');
		expect(reads).toBe(21);
	});

	test('Server windows larger than the list read every record file', async () => {
		for (const windowSize of [50, 100] as const) {
			const reads = await countRecordReads(async () => {
				await query(sessionA2, {
					timeControlId: Blitz,
					windowSize,
					reset: true,
				});
			});
			const window = serverWindow(sessionA2.session);
			expect(window.games.length).toBe(numBlitz);
			expect(window.hasMoreOlder).toBe(false);
			expect(reads).toBe(24);
		}
	});

	test('Only the record files within the dates are read', async () => {
		let output;
		const reads = await countRecordReads(async () => {
			output = await query(sessionA2, {
				timeControlId: Blitz,
				startDate: '2024-01-05',
				endDate: '2024-01-05',
				reset: true,
			});
		});
		const out = output as unknown as QueryGamesListOutput;
		expect(titles(out)).toEqual(
			expectedTitles(anyGame, Blitz, '2024-01-05', '2024-01-05'),
		);
		expect(out.hasNext).toBe(false);
		expect(reads).toBe(1);
	});
});

describe('Moves inside the server window', () => {
	test('Build the server window', async () => {
		await query(sessionA1, { timeControlId: Blitz, reset: true });
		expect(serverWindow(sessionA1.session).games.length).toBe(100);
	});

	test('Next and previous window: no record file is read', async () => {
		const before = serverWindow(sessionA1.session);
		const offsets = [10, 20, 30, 40, 50, 60, 70, 80, 90, 80, 70, 10, 0];
		const reads = await countRecordReads(async () => {
			for (const offset of offsets) {
				const out = await query(sessionA1, { timeControlId: Blitz, offset });
				expect(out.offset).toBe(offset);
				expect(titles(out)).toEqual(blitzAll.slice(offset, offset + 10));
				expect(out.hasPrevious).toBe(offset > 0);
				expect(out.hasNext).toBe(true);
			}
		});
		expect(reads).toBe(0);
		expect(serverWindow(sessionA1.session)).toBe(before);
		expect(before.serverStartIndex).toBe(0);
	});

	test('Next and previous game: no record file is read', async () => {
		const before = serverWindow(sessionA1.session);
		const reads = await countRecordReads(async () => {
			for (let offset = 1; offset <= 90; ++offset) {
				const out = await query(sessionA1, { timeControlId: Blitz, offset });
				expect(titles(out)).toEqual(blitzAll.slice(offset, offset + 10));
			}
			for (let offset = 89; offset >= 0; --offset) {
				const out = await query(sessionA1, { timeControlId: Blitz, offset });
				expect(titles(out)).toEqual(blitzAll.slice(offset, offset + 10));
			}
		});
		expect(reads).toBe(0);
		expect(serverWindow(sessionA1.session)).toBe(before);
	});
});

describe('Moving the server window', () => {
	test('Past the older boundary: G_1..G_100 to G_51..G_150', async () => {
		const before = serverWindow(sessionA1.session);
		expect(before.games[0].game.title).toBe('G_1');
		expect(before.games[99].game.title).toBe('G_100');
		const reused = before.games.slice(50);

		let output;
		const reads = await countRecordReads(async () => {
			// the client window G_91..G_100 moves to G_101..G_110
			output = await query(sessionA1, { timeControlId: Blitz, offset: 100 });
		});
		const out = output as unknown as QueryGamesListOutput;
		expect(titles(out)).toEqual(blitzAll.slice(100, 110));
		expect(out.offset).toBe(100);
		expect(out.hasPrevious).toBe(true);
		expect(out.hasNext).toBe(true);

		const window = serverWindow(sessionA1.session);
		expect(window.serverStartIndex).toBe(50);
		expect(window.games.length).toBe(100);
		expect(window.hasMoreOlder).toBe(true);
		expect(window.games[0].game.title).toBe('G_51');
		expect(window.games[99].game.title).toBe('G_150');

		// G_51..G_100 were already in memory
		for (let k = 0; k < 50; ++k) {
			expect(window.games[k]).toBe(reused[k]);
		}
		// G_101..G_150 are 5 record files, and one more file is needed to know
		// that there are older games.
		expect(reads).toBe(6);
	});

	test('Moves inside the new window read nothing', async () => {
		const reads = await countRecordReads(async () => {
			for (const offset of [50, 60, 90, 120, 140, 100]) {
				const out = await query(sessionA1, { timeControlId: Blitz, offset });
				expect(titles(out)).toEqual(blitzAll.slice(offset, offset + 10));
			}
		});
		expect(reads).toBe(0);
		expect(serverWindow(sessionA1.session).serverStartIndex).toBe(50);
	});

	test('Next game past the boundary moves the window', async () => {
		const out = await query(sessionA1, { timeControlId: Blitz, offset: 141 });
		expect(titles(out)).toEqual(blitzAll.slice(141, 151));
		const window = serverWindow(sessionA1.session);
		expect(window.serverStartIndex).toBe(91);
		expect(window.games.length).toBe(100);
		expect(window.games[0].game.title).toBe('G_92');
	});

	test('Past the newer boundary: G_51..G_150 to G_1..G_100', async () => {
		await query(sessionA2, { timeControlId: Blitz, reset: true });
		await query(sessionA2, { timeControlId: Blitz, offset: 100 });
		const before = serverWindow(sessionA2.session);
		expect(before.serverStartIndex).toBe(50);
		const reused = before.games.slice(0, 50);

		let output;
		const reads = await countRecordReads(async () => {
			// inside the window
			await query(sessionA2, { timeControlId: Blitz, offset: 50 });
			// the client window G_51..G_60 moves to G_41..G_50
			output = await query(sessionA2, { timeControlId: Blitz, offset: 40 });
		});
		const out = output as unknown as QueryGamesListOutput;
		expect(titles(out)).toEqual(blitzAll.slice(40, 50));
		expect(out.offset).toBe(40);

		const window = serverWindow(sessionA2.session);
		expect(window.serverStartIndex).toBe(0);
		expect(window.games.length).toBe(100);
		expect(window.hasMoreOlder).toBe(true);
		expect(window.games[0].game.title).toBe('G_1');
		expect(window.games[99].game.title).toBe('G_100');

		// G_51..G_100 were already in memory
		for (let k = 0; k < 50; ++k) {
			expect(window.games[50 + k]).toBe(reused[k]);
		}
		// G_1..G_50 are 5 record files
		expect(reads).toBe(5);
	});

	test('Next game and previous game at the boundaries', async () => {
		await query(sessionA2, { timeControlId: Blitz, reset: true });
		for (const offset of [90, 91, 90, 91, 92]) {
			const out = await query(sessionA2, { timeControlId: Blitz, offset });
			expect(titles(out)).toEqual(blitzAll.slice(offset, offset + 10));
		}
		expect(serverWindow(sessionA2.session).serverStartIndex).toBe(41);

		for (const offset of [41, 40, 41, 40]) {
			const out = await query(sessionA2, { timeControlId: Blitz, offset });
			expect(titles(out)).toEqual(blitzAll.slice(offset, offset + 10));
		}
		expect(serverWindow(sessionA2.session).serverStartIndex).toBe(0);
	});

	test('Jumps far away rebuild the window', async () => {
		await query(sessionA2, { timeControlId: Blitz, reset: true });

		let output;
		const reads = await countRecordReads(async () => {
			output = await query(sessionA2, { timeControlId: Blitz, offset: 200 });
		});
		const out = output as unknown as QueryGamesListOutput;
		expect(titles(out)).toEqual(blitzAll.slice(200, 210));
		expect(out.hasNext).toBe(true);

		const window = serverWindow(sessionA2.session);
		expect(window.serverStartIndex).toBe(150);
		expect(window.games.length).toBe(90);
		expect(window.hasMoreOlder).toBe(false);
		expect(reads).toBe(24);

		const back = await countRecordReads(async () => {
			output = await query(sessionA2, { timeControlId: Blitz, offset: 0 });
		});
		expect(titles(output as unknown as QueryGamesListOutput)).toEqual(
			blitzAll.slice(0, 10),
		);
		expect(serverWindow(sessionA2.session).serverStartIndex).toBe(0);
		expect(back).toBe(11);
	});

	test('The end of the list', async () => {
		await query(sessionA2, { timeControlId: Blitz, reset: true });

		const last = await query(sessionA2, { timeControlId: Blitz, offset: 230 });
		expect(titles(last)).toEqual(blitzAll.slice(230));
		expect(last.hasNext).toBe(false);
		expect(last.hasPrevious).toBe(true);

		const partial = await query(sessionA2, {
			timeControlId: Blitz,
			offset: 235,
		});
		expect(titles(partial)).toEqual([
			'G_236',
			'G_237',
			'G_238',
			'G_239',
			'G_240',
		]);
		expect(partial.hasNext).toBe(false);

		const beyond = await query(sessionA2, {
			timeControlId: Blitz,
			offset: 500,
		});
		expect(beyond.games).toEqual([]);
		expect(beyond.hasNext).toBe(false);
		expect(beyond.hasPrevious).toBe(true);
	});
});

describe('Lists with several time controls and several users', () => {
	test('Own games of b (no game of c), all time controls', async () => {
		await checkPages(
			sessionB,
			{ listType: 'own', timeControlId: allTimeControls },
			expectedTitles(involves(b)),
		);
	});

	test('Own games of a, all time controls, 20 games', async () => {
		await checkPages(
			sessionA1,
			{ listType: 'own', windowSize: 20 },
			expectedTitles(involves(a)),
		);
	});

	test('Own games of c', async () => {
		const expected = expectedTitles(involves(c));
		expect(expected.length).toBe(5);
		await checkPages(
			sessionC,
			{ listType: 'own', timeControlId: Blitz },
			expected,
		);
	});

	test('All games, one time control', async () => {
		await checkPages(
			sessionB,
			{ listType: 'all', timeControlId: Rapid },
			expectedTitles(anyGame, Rapid),
		);
	});

	test('All games, between dates', async () => {
		await checkPages(
			sessionA1,
			{
				listType: 'all',
				startDate: '2024-01-05',
				endDate: '2024-01-20',
				windowSize: 20,
			},
			expectedTitles(anyGame, allTimeControls, '2024-01-05', '2024-01-20'),
		);
	});

	test('All games, 50 and 100 games per window', async () => {
		for (const windowSize of [50, 100] as const) {
			await checkPages(
				sessionA2,
				{ listType: 'all', windowSize },
				expectedTitles(anyGame),
			);
		}
	});

	test('Games played at the same time are sorted by time control', async () => {
		const out = await query(sessionA1, {
			listType: 'all',
			reset: true,
			windowSize: 10,
			offset: 0,
		});
		const all = expectedTitles(anyGame);
		expect(titles(out)).toEqual(all.slice(0, 10));
		// the last Rapid game was played at the same time as the Blitz game G_4
		expect(all.indexOf('R_59')).toBe(3);
		expect(all.indexOf('G_4')).toBe(4);
	});
});

describe('Changing a filter replaces the server window', () => {
	const base: Query = {
		listType: 'own',
		timeControlId: Blitz,
		windowSize: 10,
	};
	const changes: [string, Query][] = [
		['the scope of the list', { listType: 'all' }],
		['the time control', { timeControlId: Rapid }],
		['the time control (to all)', { timeControlId: allTimeControls }],
		['the first date', { startDate: '2024-01-05' }],
		['the last date', { endDate: '2024-01-20' }],
		['the number of games', { windowSize: 20 }],
	];

	for (const [name, change] of changes) {
		test(`Change ${name}`, async () => {
			await query(sessionB, { ...base, reset: true });
			await query(sessionB, { ...base, offset: 50 });
			const before = serverWindow(sessionB.session);
			expect(
				await query(sessionB, { ...base, offset: 50 }).then((o) => o.offset),
			).toBe(50);

			// the client asks for offset 50, but the filters are different
			const q = { ...base, ...change };
			const out = await query(sessionB, { ...q, offset: 50 });
			expect(out.offset).toBe(0);
			expect(out.hasPrevious).toBe(false);

			const window = serverWindow(sessionB.session);
			expect(window).not.toBe(before);
			expect(window.serverStartIndex).toBe(0);
			expect(window.criteria.listType).toBe(q.listType);
			expect(window.criteria.timeControlId).toBe(q.timeControlId);
			expect(window.criteria.startDate).toBe(q.startDate ?? '');
			expect(window.criteria.endDate).toBe(q.endDate ?? '');
			expect(window.criteria.windowSize).toBe(q.windowSize!);

			const expectedFilter = q.listType === 'all' ? anyGame : involves(b);
			const expected = expectedTitles(
				expectedFilter,
				q.timeControlId,
				q.startDate ?? '',
				q.endDate ?? '',
			);
			expect(titles(out)).toEqual(expected.slice(0, q.windowSize!));
		});
	}

	test('The same filters keep the window', async () => {
		await query(sessionB, { ...base, reset: true });
		const before = serverWindow(sessionB.session);
		await query(sessionB, { ...base, offset: 20 });
		await query(sessionB, { ...base, offset: 0 });
		expect(serverWindow(sessionB.session)).toBe(before);
	});

	test('Reset rebuilds the window', async () => {
		const before = serverWindow(sessionB.session);
		let output;
		const reads = await countRecordReads(async () => {
			output = await query(sessionB, { ...base, offset: 30, reset: true });
		});
		const out = output as unknown as QueryGamesListOutput;
		expect(out.offset).toBe(0);
		expect(titles(out)).toEqual(
			expectedTitles(involves(b), Blitz).slice(0, 10),
		);
		expect(serverWindow(sessionB.session)).not.toBe(before);
		expect(reads).toBe(11);
	});
});

describe('Each session has its own server window', () => {
	test('Two devices of the same user', async () => {
		await query(sessionA1, { timeControlId: Blitz, reset: true });
		await query(sessionA2, {
			timeControlId: Rapid,
			windowSize: 20,
			reset: true,
		});

		const windowA1 = serverWindow(sessionA1.session);
		const windowA2 = serverWindow(sessionA2.session);
		expect(windowA1).not.toBe(windowA2);
		expect(windowA1.criteria.timeControlId).toBe(Blitz);
		expect(windowA2.criteria.timeControlId).toBe(Rapid);

		await query(sessionA1, { timeControlId: Blitz, offset: 100 });
		expect(serverWindow(sessionA1.session).serverStartIndex).toBe(50);
		expect(serverWindow(sessionA2.session)).toBe(windowA2);
		expect(windowA2.serverStartIndex).toBe(0);
		expect(windowA2.criteria.windowSize).toBe(20);
	});

	test('Two users', async () => {
		await query(sessionA1, { timeControlId: Blitz, reset: true });
		await query(sessionB, { timeControlId: Blitz, reset: true });
		await query(sessionC, { timeControlId: Blitz, reset: true });

		const windowA1 = serverWindow(sessionA1.session);
		const windowB = serverWindow(sessionB.session);
		const windowC = serverWindow(sessionC.session);
		expect(windowB).not.toBe(windowA1);
		expect(windowC).not.toBe(windowA1);
		expect(windowC.games.length).toBe(5);
		expect(windowB.games.length).toBe(100);

		// the window of b does not have the games of c
		const gamesOfC = new Set(windowC.games.map((g) => g.game.title));
		for (const g of windowB.games) {
			expect(gamesOfC.has(g.game.title)).toBe(false);
		}

		await query(sessionB, { timeControlId: Blitz, offset: 100 });
		expect(serverWindow(sessionA1.session)).toBe(windowA1);
		expect(serverWindow(sessionC.session)).toBe(windowC);
	});

	test('The manager stores one window per session', () => {
		const manager = GameWindowsManager.getInstance();
		expect(manager.numWindows()).toBe(4);
		expect(manager.hasWindow(sessionA1.session)).toBe(true);
		expect(manager.hasWindow(sessionA2.session)).toBe(true);
		expect(manager.hasWindow(sessionB.session)).toBe(true);
		expect(manager.hasWindow(sessionC.session)).toBe(true);
		expect(manager.hasWindow({ ...sessionC.session, token: 'other' })).toBe(
			false,
		);
	});
});

describe('Creating and deleting games', () => {
	let deletedId: GameId;

	test('The server window is not invalidated', async () => {
		await query(sessionA1, { timeControlId: Blitz, reset: true });
		const before = serverWindow(sessionA1.session);
		const firstPage = blitzAll.slice(0, 10);
		deletedId = before.games[2].game.id;
		expect(before.games[2].game.title).toBe('G_3');

		createGame('NEW', aU, bU, Blitz, Blitz5p3, '2024-02-01..12:00:00:000');
		expect(() => gameDelete(aU, deletedId)).not.toThrow();

		let output;
		const reads = await countRecordReads(async () => {
			output = await query(sessionA1, { timeControlId: Blitz });
		});
		const out = output as unknown as QueryGamesListOutput;
		expect(titles(out)).toEqual(firstPage);
		expect(reads).toBe(0);
		expect(serverWindow(sessionA1.session)).toBe(before);

		const second = await query(sessionA1, { timeControlId: Blitz, offset: 10 });
		expect(titles(second)).toEqual(blitzAll.slice(10, 20));
	});

	test('Leaving the page does not invalidate the window either', async () => {
		// other sessions and lists are queried in the meantime
		await query(sessionB, { timeControlId: Rapid, reset: true });
		const out = await query(sessionA1, { timeControlId: Blitz });
		expect(titles(out)).toEqual(blitzAll.slice(0, 10));
	});

	test('Moving the window after the changes reads only untouched games', async () => {
		// the record files of G_101..G_150 were not modified
		const out = await query(sessionA1, { timeControlId: Blitz, offset: 100 });
		expect(titles(out)).toEqual(blitzAll.slice(100, 110));
		expect(serverWindow(sessionA1.session).serverStartIndex).toBe(50);

		// go back to the beginning of the server window
		await query(sessionA1, { timeControlId: Blitz, offset: 0 });
		expect(serverWindow(sessionA1.session).serverStartIndex).toBe(0);
	});

	test('Loading the page (reset) rebuilds the window', async () => {
		const before = serverWindow(sessionA1.session);
		let output;
		const reads = await countRecordReads(async () => {
			output = await query(sessionA1, { timeControlId: Blitz, reset: true });
		});
		const out = output as unknown as QueryGamesListOutput;

		const expected = ['NEW'].concat(blitzAll.filter((t) => t !== 'G_3'));
		expect(titles(out)).toEqual(expected.slice(0, 10));
		expect(serverWindow(sessionA1.session)).not.toBe(before);
		// the record file of the new game, 10 record files with the other games
		// of the window, and one more file to know that there are older games.
		expect(reads).toBe(12);
	});

	test('Sliding across a deleted sole-game record file does not throw', async () => {
		// Add a sole game on an older day so its record file is removed on delete.
		createGame('SOLE_OLD', aU, bU, Blitz, Blitz5p3, '2023-12-31..12:00:00:000');

		// Find the IDs of NEW (sole game on 2024-02-01) and SOLE_OLD (2023-12-31).
		const fullOut = await query(sessionA2, {
			timeControlId: Blitz,
			windowSize: 100,
			reset: true,
		});
		const fullWindow = serverWindow(sessionA2.session);
		const newGame = fullWindow.games.find((g) => g.game.title === 'NEW');
		const soleOldGame = fullWindow.games.find(
			(g) => g.game.title === 'SOLE_OLD',
		);
		expect(fullOut.games.length).toBe(100);
		expect(newGame).toBeDefined();
		expect(soleOldGame).toBeDefined();

		// Build a live 100-game server window whose cached record list includes
		// both 2024-02-01 and 2023-12-31.
		await query(sessionA1, { timeControlId: Blitz, reset: true });
		const window = serverWindow(sessionA1.session);
		expect(window.regions[0].records).toContain('2024-02-01');
		expect(window.regions[0].records).toContain('2023-12-31');

		// Delete both sole-game days, removing their record files from disk.
		expect(() => gameDelete(aU, newGame!.game.id)).not.toThrow();
		expect(() => gameDelete(aU, soleOldGame!.game.id)).not.toThrow();
		expect(fs.existsSync('tests/webpage/database/games/Blitz/2024-02-01')).toBe(
			false,
		);
		expect(fs.existsSync('tests/webpage/database/games/Blitz/2023-12-31')).toBe(
			false,
		);

		// Slide forward across the vanished 2023-12-31 record file (OlderStream).
		await query(sessionA1, { timeControlId: Blitz, offset: 100 });
		await query(sessionA1, { timeControlId: Blitz, offset: 150 });
		const tail = await query(sessionA1, { timeControlId: Blitz, offset: 230 });
		expect(tail.games[tail.games.length - 1].title).toBe('G_240');
		expect(tail.hasNext).toBe(false);

		// Slide backward across the vanished 2024-02-01 record file (NewerStream).
		await query(sessionA1, { timeControlId: Blitz, offset: 100 });
		await query(sessionA1, { timeControlId: Blitz, offset: 50 });
		const head = await query(sessionA1, { timeControlId: Blitz, offset: 0 });
		expect(head.offset).toBe(0);
		expect(head.games[0].title).toBe('G_1');
		expect(head.hasPrevious).toBe(false);
	});
});

describe('Sessions end', () => {
	test('Logging out of a device deletes its window', () => {
		const manager = GameWindowsManager.getInstance();
		expect(manager.hasWindow(sessionA2.session)).toBe(true);
		sessionIdDelete(sessionA2.session);
		expect(manager.hasWindow(sessionA2.session)).toBe(false);
		expect(manager.hasWindow(sessionA1.session)).toBe(true);
		expect(manager.hasWindow(sessionB.session)).toBe(true);
	});

	test('Logging out of all the devices deletes all the windows of a user', () => {
		const manager = GameWindowsManager.getInstance();
		sessionUserDeleteAll(sessionA1.session);
		expect(manager.hasWindow(sessionA1.session)).toBe(false);
		expect(manager.hasWindow(sessionB.session)).toBe(true);
		expect(manager.hasWindow(sessionC.session)).toBe(true);
	});

	test('Clear the server memory', () => {
		expect(() => clearServer()).not.toThrow();
		expect(GameWindowsManager.getInstance().numWindows()).toBe(0);
	});
});
