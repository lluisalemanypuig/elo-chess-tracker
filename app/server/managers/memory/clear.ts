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

import { ChallengesManager } from '@server/managers/challenges-manager';
import { ConfigurationManager } from '@server/managers/configuration-manager';
import { EnvironmentManager } from '@server/managers/environment-manager';
import { GameWindowsManager } from '@server/managers/game-windows-manager';
import { GamesManager } from '@server/managers/games-manager';
import { GraphsManager } from '@server/managers/graphs-manager';
import { RatingSystemManager } from '@server/managers/rating-system-manager';
import { SessionIDManager } from '@server/managers/session-id-manager';
import { UserRoleToUserAction } from '@server/managers/user-role-action';
import { UsersBehavior } from '@server/managers/users-behavior';
import { UsersManager } from '@server/managers/users-manager';

/**
 * @brief Clear the memory of the server
 *
 * That is, the RAM memory, not the disk memory.
 */
export function clearServer() {
	UsersManager.getInstance().clear();
	UsersBehavior.getInstance().clear();
	EnvironmentManager.getInstance().clear();
	ConfigurationManager.getInstance().clear();
	UserRoleToUserAction.getInstance().clear();
	RatingSystemManager.getInstance().clear();
	SessionIDManager.getInstance().clear();
	ChallengesManager.getInstance().clear();
	GamesManager.getInstance().clear();
	GameWindowsManager.getInstance().clear();
	GraphsManager.getInstance().clear();
}
