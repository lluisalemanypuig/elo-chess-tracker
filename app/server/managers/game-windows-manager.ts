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

import { PlayerPublicId } from '@common/models/player-id';
import { SessionId } from '@common/models/session-id';
import { ServerGameWindow } from '@server/models/game-window';

/**
 * @brief Game Windows Manager singleton class
 *
 * This class stores in memory, for every live session (that is, for every
 * account and every device), the segment of the list of games that the session
 * is browsing. See @ref ServerGameWindow.
 */
export class GameWindowsManager {
	// The only instance of this class
	private static instance: GameWindowsManager;

	constructor() {
		if (GameWindowsManager.instance) {
			return GameWindowsManager.instance;
		}
		GameWindowsManager.instance = this;
	}

	static getInstance(): GameWindowsManager {
		GameWindowsManager.instance =
			GameWindowsManager.instance || new GameWindowsManager();
		return GameWindowsManager.instance;
	}

	// Windows of the sessions of each user: public id -> token -> window
	private windows: Map<PlayerPublicId, Map<string, ServerGameWindow>> =
		new Map();

	clear() {
		this.windows.clear();
	}

	numWindows(): number {
		let total = 0;
		for (const userWindows of this.windows.values()) {
			total += userWindows.size;
		}
		return total;
	}

	hasWindow(session: SessionId): boolean {
		return this.getWindow(session) !== undefined;
	}
	getWindow(session: SessionId): ServerGameWindow | undefined {
		return this.windows.get(session.publicId)?.get(session.token);
	}
	setWindow(session: SessionId, window: ServerGameWindow) {
		let userWindows = this.windows.get(session.publicId);
		if (userWindows === undefined) {
			userWindows = new Map();
			this.windows.set(session.publicId, userWindows);
		}
		userWindows.set(session.token, window);
	}

	removeWindow(session: SessionId) {
		const userWindows = this.windows.get(session.publicId);
		if (userWindows === undefined) {
			return;
		}
		userWindows.delete(session.token);
		if (userWindows.size === 0) {
			this.windows.delete(session.publicId);
		}
	}
	removeUserWindows(publicId: PlayerPublicId) {
		this.windows.delete(publicId);
	}
}
