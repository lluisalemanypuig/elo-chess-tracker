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

import { toPlayerPublicId } from '@common/models/player-id';
import { SessionId } from '@common/models/session-id';
import { toTimeControlId } from '@common/models/time-control';
import { GameWindowsManager } from '@server/managers/game-windows-manager';
import { ServerGameWindow } from '@server/models/game-window';

function makeSession(token: string, publicId: number): SessionId {
	return { token, publicId: toPlayerPublicId(`${publicId}`) };
}

function makeWindow(serverStartIndex: number): ServerGameWindow {
	return {
		criteria: {
			listType: 'own',
			timeControlId: toTimeControlId(''),
			startDate: '',
			endDate: '',
			windowSize: 10,
		},
		games: [],
		serverStartIndex,
		hasMoreOlder: false,
		regions: [],
	};
}

describe('Game windows manager', () => {
	test('Singleton', () => {
		expect(GameWindowsManager.getInstance()).toBe(
			GameWindowsManager.getInstance(),
		);
		expect(new GameWindowsManager()).toBe(GameWindowsManager.getInstance());
	});

	test('Empty', () => {
		const manager = GameWindowsManager.getInstance();
		manager.clear();
		expect(manager.numWindows()).toBe(0);
		expect(manager.hasWindow(makeSession('a', 1))).toBe(false);
		expect(manager.getWindow(makeSession('a', 1))).toBeUndefined();
		expect(() => manager.removeWindow(makeSession('a', 1))).not.toThrow();
		expect(() =>
			manager.removeUserWindows(toPlayerPublicId('1')),
		).not.toThrow();
	});

	test('Windows are stored per token and per user', () => {
		const manager = GameWindowsManager.getInstance();
		manager.clear();

		const w1 = makeWindow(1);
		const w2 = makeWindow(2);
		const w3 = makeWindow(3);
		manager.setWindow(makeSession('a', 1), w1);
		manager.setWindow(makeSession('b', 1), w2);
		manager.setWindow(makeSession('a', 2), w3);

		expect(manager.numWindows()).toBe(3);
		expect(manager.getWindow(makeSession('a', 1))).toBe(w1);
		expect(manager.getWindow(makeSession('b', 1))).toBe(w2);
		expect(manager.getWindow(makeSession('a', 2))).toBe(w3);
		expect(manager.getWindow(makeSession('b', 2))).toBeUndefined();
	});

	test('Replace a window', () => {
		const manager = GameWindowsManager.getInstance();
		manager.clear();

		manager.setWindow(makeSession('a', 1), makeWindow(1));
		const w = makeWindow(2);
		manager.setWindow(makeSession('a', 1), w);
		expect(manager.numWindows()).toBe(1);
		expect(manager.getWindow(makeSession('a', 1))).toBe(w);
	});

	test('Remove the window of a session', () => {
		const manager = GameWindowsManager.getInstance();
		manager.clear();

		manager.setWindow(makeSession('a', 1), makeWindow(1));
		manager.setWindow(makeSession('b', 1), makeWindow(2));
		manager.setWindow(makeSession('a', 2), makeWindow(3));

		manager.removeWindow(makeSession('a', 1));
		expect(manager.numWindows()).toBe(2);
		expect(manager.hasWindow(makeSession('a', 1))).toBe(false);
		expect(manager.hasWindow(makeSession('b', 1))).toBe(true);
		expect(manager.hasWindow(makeSession('a', 2))).toBe(true);
	});

	test('Remove all the windows of a user', () => {
		const manager = GameWindowsManager.getInstance();
		manager.clear();

		manager.setWindow(makeSession('a', 1), makeWindow(1));
		manager.setWindow(makeSession('b', 1), makeWindow(2));
		manager.setWindow(makeSession('a', 2), makeWindow(3));

		manager.removeUserWindows(toPlayerPublicId('1'));
		expect(manager.numWindows()).toBe(1);
		expect(manager.hasWindow(makeSession('a', 2))).toBe(true);
	});

	test('Clear', () => {
		const manager = GameWindowsManager.getInstance();
		manager.setWindow(makeSession('a', 1), makeWindow(1));
		manager.clear();
		expect(manager.numWindows()).toBe(0);
		expect(manager.hasWindow(makeSession('a', 1))).toBe(false);
	});
});
