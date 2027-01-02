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
	QueryGamesListAllInputSchema,
	QueryGamesListOutput,
	QueryGamesListOwnInputSchema,
} from '@common/api/schemas/query-games';
import { toPlayerPrivateId } from '@common/models/player-id';
import {
	toTimeControlId,
	toTimeControlName,
} from '@common/models/time-control';
import { toUserGivenName } from '@common/models/user-given-name';
import { isNotDefined } from '@common/utils/is-defined';
import { DateMajorBound, toDateMajor } from '@common/utils/time';
import { clearServer } from '@server/managers/memory/clear';
import { serverInitFromData } from '@server/managers/memory/initialization';
import { userAddNew } from '@server/managers/users';
import { UsersManager } from '@server/managers/users-manager';
import { PublicError } from '@server/models/error-types/public-error';
import { User, UserSession } from '@server/models/user';
import { getQueryGameListAll, getQueryGameListOwn } from '@server/query-games';
import {
	makeConfiguration,
	runCommand,
	TestError,
	testGameAddNew,
} from '@tests';

const Classical = toTimeControlId('Classical');
const Classical90p30 = toTimeControlName('Classical (90 + 30)');

const Rapid = toTimeControlId('Rapid');
const Rapid12p5 = toTimeControlName('Rapid (12 + 5)');

const Blitz = toTimeControlId('Blitz');
const Blitz5p3 = toTimeControlName('Blitz (5 + 3)');

const allTimeControls = toTimeControlId('');

const configuration = makeConfiguration({
	timeControls: [
		{
			id: Classical,
			name: Classical90p30,
		},
		{
			id: Rapid,
			name: Rapid12p5,
		},
		{
			id: Blitz,
			name: Blitz5p3,
		},
	],
	permissions: {
		admin: [
			'CREATE_USER',
			'ASSIGN_ROLE',
			'ASSIGN_ROLE_ADMIN',
			'SEE_GAMES',
			'SEE_GAMES_ADMIN',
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
let outsiderU: User;

const a = toPlayerPrivateId('a');
const b = toPlayerPrivateId('b');
const c = toPlayerPrivateId('c');
const outsider = toPlayerPrivateId('outsider');

function makeSession(user: User): UserSession {
	const data = UsersManager.getInstance().getAllUserDataByPrivateId(
		user.username,
	);
	if (isNotDefined(data)) {
		throw new TestError(`Could not find data of user '${user.username}'.`);
	}
	return { user, session: { token: 'token', publicId: data.publicId } };
}

function titles(games: QueryGamesListOutput['games']): string[] {
	return games.map((g) => g.title);
}

function bound(s: string): DateMajorBound {
	return s === '' ? '' : toDateMajor(s);
}

async function queryOwn(
	user: User,
	timeControlId: string,
	startDate: string,
	endDate: string,
) {
	const output = await getQueryGameListOwn(makeSession(user), {
		timeControlId: toTimeControlId(timeControlId),
		startDate: bound(startDate),
		endDate: bound(endDate),
		windowSize: 10,
		offset: 0,
		reset: true,
	});
	return output.games;
}

async function queryAll(
	user: User,
	timeControlId: string,
	startDate: string,
	endDate: string,
) {
	const output = await getQueryGameListAll(makeSession(user), {
		timeControlId: toTimeControlId(timeControlId),
		startDate: bound(startDate),
		endDate: bound(endDate),
		windowSize: 10,
		offset: 0,
		reset: true,
	});
	return output.games;
}

function addGame(
	title: string,
	white: User,
	black: User,
	timeControlId: string,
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
}

describe('Input schemas', () => {
	const schemas = [
		['own', QueryGamesListOwnInputSchema],
		['all', QueryGamesListAllInputSchema],
	] as const;

	for (const [name, schema] of schemas) {
		test(`'${name}': dates may be omitted`, () => {
			const parse = schema.safeParse({ timeControlId: 'Blitz' });
			expect(parse.success).toBe(true);
			expect(parse.data).toEqual({
				timeControlId: 'Blitz',
				startDate: '',
				endDate: '',
				windowSize: 10,
				offset: 0,
				reset: false,
			});
		});

		test(`'${name}': dates may be empty`, () => {
			const parse = schema.safeParse({
				timeControlId: '',
				startDate: '',
				endDate: '',
			});
			expect(parse.success).toBe(true);
			expect(parse.data).toEqual({
				timeControlId: '',
				startDate: '',
				endDate: '',
				windowSize: 10,
				offset: 0,
				reset: false,
			});
		});

		test(`'${name}': valid dates`, () => {
			const parse = schema.safeParse({
				timeControlId: 'Rapid',
				startDate: '2024-02-29',
				endDate: '2025-01-15',
			});
			expect(parse.success).toBe(true);
			expect(parse.data).toEqual({
				timeControlId: 'Rapid',
				startDate: '2024-02-29',
				endDate: '2025-01-15',
				windowSize: 10,
				offset: 0,
				reset: false,
			});
		});

		test(`'${name}': only one of the bounds`, () => {
			const parse = schema.safeParse({
				timeControlId: '',
				startDate: '2025-01-15',
			});
			expect(parse.data).toEqual({
				timeControlId: '',
				startDate: '2025-01-15',
				endDate: '',
				windowSize: 10,
				offset: 0,
				reset: false,
			});

			const parse2 = schema.safeParse({
				timeControlId: '',
				endDate: '2025-01-15',
			});
			expect(parse2.data).toEqual({
				timeControlId: '',
				startDate: '',
				endDate: '2025-01-15',
				windowSize: 10,
				offset: 0,
				reset: false,
			});
		});

		test(`'${name}': window parameters are sent as strings`, () => {
			const parse = schema.safeParse({
				timeControlId: '',
				windowSize: '50',
				offset: '120',
				reset: 'true',
			});
			expect(parse.success).toBe(true);
			expect(parse.data).toEqual({
				timeControlId: '',
				startDate: '',
				endDate: '',
				windowSize: 50,
				offset: 120,
				reset: true,
			});

			for (const windowSize of ['10', '20', '50', '100']) {
				const p = schema.safeParse({ timeControlId: '', windowSize });
				expect(p.data?.windowSize).toBe(Number(windowSize));
			}
			expect(
				schema.safeParse({ timeControlId: '', reset: 'false' }).data?.reset,
			).toBe(false);
		});

		test(`'${name}': malformed window parameters`, () => {
			for (const windowSize of [
				'0',
				'5',
				'15',
				'200',
				'-10',
				'10.5',
				'ten',
				'',
			]) {
				expect(
					schema.safeParse({ timeControlId: '', windowSize }).success,
				).toBe(false);
			}
			for (const offset of ['-1', '1.5', 'first', '', '1e3', '9999999999']) {
				expect(schema.safeParse({ timeControlId: '', offset }).success).toBe(
					false,
				);
			}
			for (const reset of ['yes', '1', '', 'TRUE']) {
				expect(schema.safeParse({ timeControlId: '', reset }).success).toBe(
					false,
				);
			}
			expect(
				schema.safeParse({ timeControlId: '', windowSize: 10 }).success,
			).toBe(false);
			expect(schema.safeParse({ timeControlId: '', offset: 0 }).success).toBe(
				false,
			);
			expect(schema.safeParse({ timeControlId: '', reset: true }).success).toBe(
				false,
			);
		});

		test(`'${name}': malformed dates`, () => {
			for (const date of [
				'2025-1-5',
				'15-01-2025',
				'2025/01/15',
				'2025-13-01',
				'2025-02-30',
				'2025-01-15..10:00:00:000',
				'today',
				' ',
			]) {
				expect(
					schema.safeParse({ timeControlId: '', startDate: date }).success,
				).toBe(false);
				expect(
					schema.safeParse({ timeControlId: '', endDate: date }).success,
				).toBe(false);
			}
			expect(
				schema.safeParse({ timeControlId: '', startDate: 5 }).success,
			).toBe(false);
		});

		test(`'${name}': unknown fields and missing time control`, () => {
			expect(
				schema.safeParse({ timeControlId: '', start: '2025-01-15' }).success,
			).toBe(false);
			expect(schema.safeParse({ startDate: '2025-01-15' }).success).toBe(false);
		});
	}
});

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
		outsiderU = userAddNew(admin.user, {
			username: outsider,
			firstName: toUserGivenName('O'),
			lastName: toUserGivenName('oo'),
			password: 'oooo',
			roles: [],
		});
	});

	test('Add games', () => {
		// Blitz, 4 different days (2025-01-15 has two games)
		addGame('B1', aU, bU, Blitz, Blitz5p3, '2025-01-10..10:00:00:000');
		addGame('B2', aU, cU, Blitz, Blitz5p3, '2025-01-15..09:00:00:000');
		addGame('B3', bU, cU, Blitz, Blitz5p3, '2025-01-15..18:00:00:000');
		addGame('B4', aU, bU, Blitz, Blitz5p3, '2025-01-20..12:00:00:000');
		addGame('B5', bU, cU, Blitz, Blitz5p3, '2025-02-01..08:00:00:000');

		// Rapid
		addGame('R1', aU, bU, Rapid, Rapid12p5, '2025-01-15..12:00:00:000');
		addGame('R2', bU, cU, Rapid, Rapid12p5, '2025-01-25..12:00:00:000');
	});
});

describe('Own games, a single time control', () => {
	test('No bounds', async () => {
		expect(titles(await queryOwn(aU, Blitz, '', ''))).toEqual([
			'B4',
			'B2',
			'B1',
		]);
		expect(titles(await queryOwn(bU, Blitz, '', ''))).toEqual([
			'B5',
			'B4',
			'B3',
			'B1',
		]);
		expect(titles(await queryOwn(aU, Rapid, '', ''))).toEqual(['R1']);
		expect(titles(await queryOwn(aU, Classical, '', ''))).toEqual([]);
	});

	test('Unbounded beginning (empty start date)', async () => {
		expect(titles(await queryOwn(bU, Blitz, '', '2025-01-15'))).toEqual([
			'B3',
			'B1',
		]);
		expect(titles(await queryOwn(bU, Blitz, '', '2025-01-14'))).toEqual(['B1']);
		expect(titles(await queryOwn(bU, Blitz, '', '2025-01-09'))).toEqual([]);
	});

	test('Unbounded end (empty end date)', async () => {
		expect(titles(await queryOwn(bU, Blitz, '2025-01-15', ''))).toEqual([
			'B5',
			'B4',
			'B3',
		]);
		expect(titles(await queryOwn(bU, Blitz, '2025-01-16', ''))).toEqual([
			'B5',
			'B4',
		]);
		expect(titles(await queryOwn(bU, Blitz, '2025-02-02', ''))).toEqual([]);
	});

	test('Bounded interval', async () => {
		expect(
			titles(await queryOwn(bU, Blitz, '2025-01-12', '2025-01-31')),
		).toEqual(['B4', 'B3']);
		expect(
			titles(await queryOwn(bU, Blitz, '2025-01-10', '2025-02-01')),
		).toEqual(['B5', 'B4', 'B3', 'B1']);
	});

	test('Boundaries are inclusive', async () => {
		// the game B3 is played at 18:00 but the interval ends that same day
		expect(
			titles(await queryOwn(bU, Blitz, '2025-01-15', '2025-01-15')),
		).toEqual(['B3']);
		// the game B1 is played at 10:00 but the interval starts that same day
		expect(
			titles(await queryOwn(bU, Blitz, '2025-01-10', '2025-01-10')),
		).toEqual(['B1']);
		expect(
			titles(await queryOwn(bU, Blitz, '2025-02-01', '2025-02-01')),
		).toEqual(['B5']);
	});

	test('Interval without games', async () => {
		expect(
			titles(await queryOwn(bU, Blitz, '2025-01-16', '2025-01-19')),
		).toEqual([]);
		expect(
			titles(await queryOwn(bU, Blitz, '2030-01-01', '2030-12-31')),
		).toEqual([]);
	});

	test('Inverted interval', async () => {
		expect(await queryOwn(bU, Blitz, '2025-01-20', '2025-01-10')).toEqual([]);
		expect(await queryOwn(bU, Blitz, '2025-01-16', '2025-01-15')).toEqual([]);
	});

	test('Users only see their own games', async () => {
		expect(
			titles(await queryOwn(cU, Blitz, '2025-01-15', '2025-01-20')),
		).toEqual(['B3', 'B2']);
		expect(await queryOwn(outsiderU, Blitz, '', '')).toEqual([]);
	});
});

describe('Own games, all time controls', () => {
	test('No bounds', async () => {
		expect(titles(await queryOwn(aU, allTimeControls, '', '')).sort()).toEqual([
			'B1',
			'B2',
			'B4',
			'R1',
		]);
		expect(titles(await queryOwn(bU, allTimeControls, '', '')).sort()).toEqual([
			'B1',
			'B3',
			'B4',
			'B5',
			'R1',
			'R2',
		]);
	});

	test('Unbounded beginning', async () => {
		const games = await queryOwn(bU, allTimeControls, '', '2025-01-15');
		expect(titles(games).sort()).toEqual(['B1', 'B3', 'R1']);
	});

	test('Unbounded end', async () => {
		const games = await queryOwn(bU, allTimeControls, '2025-01-20', '');
		expect(titles(games).sort()).toEqual(['B4', 'B5', 'R2']);
	});

	test('Bounded interval', async () => {
		const games = await queryOwn(
			bU,
			allTimeControls,
			'2025-01-15',
			'2025-01-25',
		);
		expect(titles(games).sort()).toEqual(['B3', 'B4', 'R1', 'R2']);
	});

	test('Boundaries are inclusive in every time control', async () => {
		const games = await queryOwn(
			bU,
			allTimeControls,
			'2025-01-15',
			'2025-01-15',
		);
		expect(titles(games).sort()).toEqual(['B3', 'R1']);

		const games2 = await queryOwn(
			bU,
			allTimeControls,
			'2025-01-25',
			'2025-01-25',
		);
		expect(titles(games2)).toEqual(['R2']);
	});

	test('Inverted interval', async () => {
		expect(
			await queryOwn(bU, allTimeControls, '2025-02-01', '2025-01-01'),
		).toEqual([]);
	});
});

describe('All games, a single time control', () => {
	test('No bounds', async () => {
		expect(titles(await queryAll(aU, Blitz, '', ''))).toEqual([
			'B5',
			'B4',
			'B3',
			'B2',
			'B1',
		]);
		expect(titles(await queryAll(aU, Rapid, '', ''))).toEqual(['R2', 'R1']);
	});

	test('Unbounded beginning', async () => {
		expect(titles(await queryAll(aU, Blitz, '', '2025-01-15'))).toEqual([
			'B3',
			'B2',
			'B1',
		]);
	});

	test('Unbounded end', async () => {
		expect(titles(await queryAll(aU, Blitz, '2025-01-20', ''))).toEqual([
			'B5',
			'B4',
		]);
	});

	test('Bounded interval', async () => {
		expect(
			titles(await queryAll(aU, Blitz, '2025-01-11', '2025-01-20')),
		).toEqual(['B4', 'B3', 'B2']);
	});

	test('Boundaries are inclusive', async () => {
		expect(
			titles(await queryAll(aU, Blitz, '2025-01-15', '2025-01-15')),
		).toEqual(['B3', 'B2']);
		expect(
			titles(await queryAll(aU, Blitz, '2025-01-20', '2025-02-01')),
		).toEqual(['B5', 'B4']);
	});

	test('Inverted interval', async () => {
		expect(await queryAll(aU, Blitz, '2025-01-20', '2025-01-15')).toEqual([]);
	});

	test('Permissions are still checked', async () => {
		await expect(queryAll(outsiderU, Blitz, '', '')).rejects.toThrow(
			PublicError,
		);
		await expect(
			queryAll(outsiderU, Blitz, '2025-01-01', '2025-12-31'),
		).rejects.toThrow(PublicError);
		await expect(
			queryAll(outsiderU, Blitz, '2025-12-31', '2025-01-01'),
		).rejects.toThrow(PublicError);
	});
});

describe('All games, all time controls', () => {
	test('No bounds, sorted by date', async () => {
		expect(titles(await queryAll(aU, allTimeControls, '', ''))).toEqual([
			'B5',
			'R2',
			'B4',
			'B3',
			'R1',
			'B2',
			'B1',
		]);
	});

	test('Unbounded beginning', async () => {
		expect(
			titles(await queryAll(aU, allTimeControls, '', '2025-01-15')),
		).toEqual(['B3', 'R1', 'B2', 'B1']);
	});

	test('Unbounded end', async () => {
		expect(
			titles(await queryAll(aU, allTimeControls, '2025-01-20', '')),
		).toEqual(['B5', 'R2', 'B4']);
	});

	test('Bounded interval', async () => {
		expect(
			titles(await queryAll(aU, allTimeControls, '2025-01-15', '2025-01-25')),
		).toEqual(['R2', 'B4', 'B3', 'R1', 'B2']);
	});

	test('Boundaries are inclusive', async () => {
		expect(
			titles(await queryAll(aU, allTimeControls, '2025-01-25', '2025-01-25')),
		).toEqual(['R2']);
		expect(
			titles(await queryAll(aU, allTimeControls, '2025-01-15', '2025-01-15')),
		).toEqual(['B3', 'R1', 'B2']);
	});

	test('Inverted interval', async () => {
		expect(
			await queryAll(aU, allTimeControls, '2025-02-01', '2025-01-01'),
		).toEqual([]);
	});

	test('Interval without games', async () => {
		expect(
			await queryAll(aU, allTimeControls, '2024-01-01', '2024-12-31'),
		).toEqual([]);
	});
});

describe('Clean up', () => {
	test('Clear the server memory', () => {
		expect(() => clearServer()).not.toThrow();
	});
});
