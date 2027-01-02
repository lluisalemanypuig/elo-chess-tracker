/*
Elo rating for a Chess Club
Copyright (C) 2023 - 2026  Lluís Alemany Puig

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published
by the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

Full source code of elo-chess-tracker:
	https://github.com/lluisalemanypuig/elo-chess-tracker
*/

import { messageFromResponse, serverCall } from '@client/action';
import { ROUTES } from '@common/api/routes';
import {
	DefaultGamesWindowSize,
	GamesWindowSize,
} from '@common/api/schemas/query-games';
import { GameId } from '@common/models/game-id';
import { resultFromTextToValue } from '@common/models/game-result';
import { TimeControlId } from '@common/models/time-control';
import { isNotDefined } from '@common/utils/is-defined';
import { DateMajorBound } from '@common/utils/time';
import 'htmx.org';

function newTextCell(text: string) {
	let cell = document.createElement('td');
	cell.textContent = text;
	return cell;
}

function newRatingCell(rating: string, increment: string) {
	let cell = document.createElement('td');

	let s1 = document.createElement('span');
	s1.textContent = rating + ' ';
	cell.appendChild(s1);

	if (increment[1] !== '0') {
		let s2 = document.createElement('span');
		s2.textContent = increment;
		if (increment[0] === '+') {
			s2.style.color = 'green';
		} else {
			s2.style.color = 'red';
		}
		cell.appendChild(s2);
	}

	return cell;
}

async function selectResultGameOnChange(event: any) {
	const select = event.target;

	const gameId = select.getAttribute('gameId');
	const newResult = select.value;

	if (newResult === select.getAttribute('originalValue')) {
		return;
	}

	const response = await serverCall({
		route: ROUTES.GAME_EDIT_RESULT,
		body: {
			id: gameId,
			newResult: newResult,
		},
	});

	if (response.status === 'error') {
		alert(messageFromResponse(response));
		return;
	}

	location.reload();
}

function newCellSelectResult(originalResult: string, gameId: string) {
	let select = document.createElement('select') as HTMLSelectElement;

	{
		const addResultOption = function (text: string) {
			let optionResult = document.createElement('option') as HTMLOptionElement;
			optionResult.text = text;
			optionResult.value = resultFromTextToValue(text) ?? '????';
			select.appendChild(optionResult);
		};
		addResultOption('1 - 0');
		addResultOption('1/2 - 1/2');
		addResultOption('0 - 1');
	}

	select.className = 'select-edit-game';
	select.value = resultFromTextToValue(originalResult) ?? '???';
	select.onchange = selectResultGameOnChange;
	select.setAttribute(
		'originalValue',
		resultFromTextToValue(originalResult) ?? '???',
	);
	select.setAttribute('gameId', gameId);

	let cell = document.createElement('td');
	cell.appendChild(select);
	return cell;
}

async function buttonDeleteGameOnClick(event: any) {
	const button = event.target as HTMLButtonElement;

	const gameId = button.getAttribute('gameId') as GameId;
	const response = await serverCall({
		route: ROUTES.GAME_DELETE,
		body: { id: gameId },
	});

	if (response.status === 'error') {
		alert(messageFromResponse(response));
		return;
	}

	// The server does not discard the games it has stored for this session
	// when a game is deleted, so only update the rows being shown.
	button.closest('tr')?.remove();
	showGamesRange();
}
function newCellButtonDeleteGame(gameId: string) {
	let button = document.createElement('button') as HTMLButtonElement;
	button.textContent = 'Delete';
	button.className = 'button-delete-game';
	button.setAttribute('gameId', gameId);
	button.onclick = buttonDeleteGameOnClick;

	let cell = document.createElement('td');
	cell.appendChild(button);
	return cell;
}

async function triggerEditGameTitle(event: Event) {
	let input = event.target as HTMLInputElement;
	const gameId = input.getAttribute('gameId') as GameId;
	const originalTitle = input.getAttribute('originalTitle');
	const newTitle = input.value;

	if (isNotDefined(gameId)) {
		console.log('Game id could not be retrieved');
		return;
	}
	if (originalTitle === newTitle) {
		return;
	}

	const response = await serverCall({
		route: ROUTES.GAME_EDIT_TITLE,
		body: {
			id: gameId,
			title: newTitle,
		},
	});
	if (response.status === 'error') {
		alert(messageFromResponse(response));
		return;
	}

	input.setAttribute('originalTitle', newTitle);
}

async function editGameTitle(event: Event) {
	switch (event.type) {
		case 'keydown':
			const key = (event as KeyboardEvent).key;
			if (key === 'Enter') {
				triggerEditGameTitle(event);
			}
			break;

		case 'blur':
			triggerEditGameTitle(event);
			break;
	}
}

function newCellTextInput(gameId: string, title: string) {
	let input = document.createElement('input') as HTMLInputElement;
	input.value = `${title}`;
	input.className = 'input-text';
	input.setAttribute('gameId', gameId);
	input.setAttribute('originalTitle', title);
	input.onkeydown = editGameTitle;
	input.onblur = editGameTitle;

	let cell = document.createElement('td');
	cell.appendChild(input);
	return cell;
}

// Index of the first game shown, in the list sorted from most to least recent
let currentOffset: number = 0;
let currentWindowSize: GamesWindowSize = DefaultGamesWindowSize;

function dateBoundFromInput(inputId: string): DateMajorBound {
	const input = document.getElementById(inputId) as HTMLInputElement;
	return input.value as DateMajorBound;
}

function windowSizeFromSelect(): GamesWindowSize {
	const select = document.getElementById(
		'select-window-size',
	) as HTMLSelectElement;
	return Number(select.value) as GamesWindowSize;
}

function showGamesRange() {
	const table = document.getElementById('table-games') as HTMLTableElement;
	const numShown = table.tBodies[0].rows.length;

	const span = document.getElementById('span-games-range') as HTMLSpanElement;
	if (numShown === 0) {
		span.textContent = 'No games';
	} else {
		span.textContent = `Games ${currentOffset + 1} - ${currentOffset + numShown}`;
	}
}

function enableNavigationButtons(hasPrevious: boolean, hasNext: boolean) {
	const setDisabled = (id: string, disabled: boolean) => {
		(document.getElementById(id) as HTMLButtonElement).disabled = disabled;
	};
	setDisabled('button-previous-batch', !hasPrevious);
	setDisabled('button-previous-game', !hasPrevious);
	setDisabled('button-next-game', !hasNext);
	setDisabled('button-next-batch', !hasNext);
}

/**
 * @brief Shows a range of the list of games.
 * @param offset Index of the first game to show.
 * @param reset Whether the server has to discard the games it stores for this
 * session. It must be true when the page is loaded, and when any filter changes.
 */
async function fillGamesList(offset: number, reset: boolean) {
	let table = document.getElementById('table-games') as HTMLTableElement;
	const val = table.getAttribute('value');

	const selectTimeControl = document.getElementById(
		'select-time-control',
	) as HTMLSelectElement;
	const query = {
		timeControlId: selectTimeControl.options[selectTimeControl.selectedIndex]
			.value as TimeControlId,
		startDate: dateBoundFromInput('input-start-date'),
		endDate: dateBoundFromInput('input-end-date'),
		windowSize: windowSizeFromSelect(),
		offset: offset,
		reset: reset,
	};

	let response;
	if (val === 'all') {
		response = await serverCall({
			route: ROUTES.QUERY_GAME_LIST_ALL,
			query: query,
		});
	} else if (val === 'own') {
		response = await serverCall({
			route: ROUTES.QUERY_GAME_LIST_OWN,
			query: query,
		});
	} else {
		alert(`Wrong value for list '${val}'.`);
		return;
	}

	if (response.status === 'error') {
		alert(messageFromResponse(response));
		return;
	}

	const games = response.value.games;
	currentOffset = response.value.offset;
	currentWindowSize = response.value.windowSize as GamesWindowSize;

	let newTbody = document.createElement('tbody');
	for (const g of games) {
		let row = document.createElement('tr');

		if (g.editable) {
			if (g.title === '') {
				row.appendChild(newTextCell(''));
			} else {
				row.appendChild(newCellTextInput(g.id, g.title));
			}
		} else {
			row.appendChild(newTextCell(g.title));
		}

		row.appendChild(newTextCell(g.timeControlName));

		const when = g.date
			.substring(0, g.date.length - (3 + 1 + 2 + 1))
			.replace('..', ' ');
		row.appendChild(newTextCell(when));

		const whiteRatingStr = `${g.whiteRating}`;
		const whiteIncrementStr =
			g.whiteIncrement < 0 ? `${g.whiteIncrement}` : `+${g.whiteIncrement}`;
		row.appendChild(newRatingCell(whiteRatingStr, whiteIncrementStr));
		row.appendChild(newTextCell(g.white));

		if (g.editable) {
			row.appendChild(newCellSelectResult(g.result, g.id));
		} else {
			row.appendChild(newTextCell(g.result));
		}

		const blackRatingStr = `${g.blackRating}`;
		const blackIncrementStr =
			g.blackIncrement < 0 ? `${g.blackIncrement}` : `+${g.blackIncrement}`;
		row.appendChild(newTextCell(g.black));
		row.appendChild(newRatingCell(blackRatingStr, blackIncrementStr));

		if (g.deleteable) {
			row.appendChild(newCellButtonDeleteGame(g.id));
		}

		newTbody.appendChild(row);
	}

	let oldTbody = table.getElementsByTagName('tbody')[0] as HTMLElement;
	oldTbody.parentNode?.replaceChild(newTbody, oldTbody);

	enableNavigationButtons(response.value.hasPrevious, response.value.hasNext);
	showGamesRange();
}

function moveToOffset(offset: number) {
	fillGamesList(Math.max(0, offset), false);
}

function clearDateInput(inputId: string) {
	const input = document.getElementById(inputId) as HTMLInputElement;
	if (input.value === '') {
		return;
	}
	input.value = '';
	fillGamesList(0, true);
}

window.onload = async function () {
	fillGamesList(0, true);

	const onChangeFilter = () => fillGamesList(0, true);

	(
		document.getElementById('select-time-control') as HTMLSelectElement
	).onchange = onChangeFilter;
	(
		document.getElementById('select-window-size') as HTMLSelectElement
	).onchange = onChangeFilter;
	(document.getElementById('input-start-date') as HTMLInputElement).onchange =
		onChangeFilter;
	(document.getElementById('input-end-date') as HTMLInputElement).onchange =
		onChangeFilter;

	(
		document.getElementById('button-clear-start-date') as HTMLButtonElement
	).onclick = () => clearDateInput('input-start-date');
	(
		document.getElementById('button-clear-end-date') as HTMLButtonElement
	).onclick = () => clearDateInput('input-end-date');

	(
		document.getElementById('button-previous-batch') as HTMLButtonElement
	).onclick = () => moveToOffset(currentOffset - currentWindowSize);
	(
		document.getElementById('button-previous-game') as HTMLButtonElement
	).onclick = () => moveToOffset(currentOffset - 1);
	(document.getElementById('button-next-game') as HTMLButtonElement).onclick =
		() => moveToOffset(currentOffset + 1);
	(document.getElementById('button-next-batch') as HTMLButtonElement).onclick =
		() => moveToOffset(currentOffset + currentWindowSize);
};
