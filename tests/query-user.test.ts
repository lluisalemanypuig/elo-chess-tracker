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

import { QueryUserHomeOutputSchema } from '@common/api/schemas/query-user';
import { toPlayerPrivateId, toPlayerPublicId } from '@common/models/player-id';
import {
	toTimeControlId,
	toTimeControlName,
} from '@common/models/time-control';
import { toDateFull } from '@common/utils/time';
import { ChallengesManager } from '@server/managers/challenges-manager';
import { ChallengeState, newChallenge } from '@server/models/challenge';
import { getQueryUserHome } from '@server/query-user';
import { makeUser } from '@tests';

describe('Home page challenge count', () => {
	const challenges = ChallengesManager.getInstance();
	const user = makeUser({
		username: 'alice',
		firstName: 'Alice',
		lastName: 'Smith',
		password: { encrypted: 'a', iv: 'i' },
		roles: ['MEMBER'],
	});
	const session = {
		token: 'test',
		publicId: toPlayerPublicId('a'.repeat(256)),
	};

	function add(sentBy: string, sentTo: string, state: ChallengeState) {
		const challenge = newChallenge(
			challenges.newChallengeId(),
			'sample',
			toPlayerPrivateId(sentBy),
			toPlayerPrivateId(sentTo),
			toTimeControlId('Rapid'),
			toTimeControlName('Rapid (10 + 0)'),
			toDateFull('2025-01-07..17:49:20:000'),
		);
		challenge.state = state;
		challenges.addChallenge(challenge);
	}

	beforeEach(() => challenges.clear());
	afterEach(() => challenges.clear());

	test('excludes completed and unrelated challenges', async () => {
		add('alice', 'bob', 'COMPLETED');
		add('bob', 'carol', 'PENDING_ACCEPT');

		const home = await getQueryUserHome({ user, session });
		expect(home.openChallengeCount).toBe(0);
	});

	test('includes received, sent and pending result challenges once each', async () => {
		add('bob', 'alice', 'PENDING_ACCEPT');
		add('alice', 'carol', 'PENDING_ACCEPT');
		add('alice', 'dan', 'PENDING_RESULT');
		add('eve', 'alice', 'PENDING_RESULT_AGREE');

		const home = await getQueryUserHome({ user, session });
		expect(QueryUserHomeOutputSchema.parse(home).openChallengeCount).toBe(4);
	});
});
