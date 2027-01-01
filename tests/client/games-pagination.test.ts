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

import {
	DEFAULT_PAGE_SIZE,
	PAGE_SIZES,
	clampPage,
	getTotalPages,
	paginateItems,
	parsePageSize,
} from '@client/games-pagination';

describe('Games list pagination', () => {
	test('Supported page sizes', () => {
		expect(PAGE_SIZES).toEqual([10, 20, 50, 100]);
		expect(DEFAULT_PAGE_SIZE).toBe(10);
	});

	test('parsePageSize', () => {
		expect(parsePageSize('10')).toBe(10);
		expect(parsePageSize('20')).toBe(20);
		expect(parsePageSize('50')).toBe(50);
		expect(parsePageSize('100')).toBe(100);
		expect(parsePageSize('')).toBe(DEFAULT_PAGE_SIZE);
		expect(parsePageSize('15')).toBe(DEFAULT_PAGE_SIZE);
		expect(parsePageSize('abc')).toBe(DEFAULT_PAGE_SIZE);
		expect(parsePageSize('-10')).toBe(DEFAULT_PAGE_SIZE);
	});

	test('getTotalPages', () => {
		expect(getTotalPages(0, 10)).toBe(1);
		expect(getTotalPages(-5, 10)).toBe(1);
		expect(getTotalPages(1, 10)).toBe(1);
		expect(getTotalPages(10, 10)).toBe(1);
		expect(getTotalPages(11, 10)).toBe(2);
		expect(getTotalPages(20, 20)).toBe(1);
		expect(getTotalPages(21, 20)).toBe(2);
		expect(getTotalPages(100, 50)).toBe(2);
		expect(getTotalPages(101, 100)).toBe(2);
	});

	test('clampPage', () => {
		expect(clampPage(0, 25, 10)).toBe(1);
		expect(clampPage(-3, 25, 10)).toBe(1);
		expect(clampPage(Number.NaN, 25, 10)).toBe(1);
		expect(clampPage(-Infinity, 25, 10)).toBe(1);
		expect(clampPage(Infinity, 25, 10)).toBe(3);
		expect(clampPage(2.9, 25, 10)).toBe(2);
		expect(clampPage(5, 25, 10)).toBe(3);
		expect(clampPage(2, 0, 10)).toBe(1);
	});

	test('paginateItems empty list', () => {
		expect(paginateItems([], 1, 10)).toEqual({
			items: [],
			currentPage: 1,
			totalPages: 1,
			totalItems: 0,
			startIndex: 0,
			endIndex: 0,
		});
	});

	test('paginateItems slices pages and clamps after shrink', () => {
		const games = Array.from({ length: 25 }, (_, i) => i + 1);

		expect(paginateItems(games, 1, 10)).toEqual({
			items: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
			currentPage: 1,
			totalPages: 3,
			totalItems: 25,
			startIndex: 0,
			endIndex: 10,
		});
		expect(paginateItems(games, 3, 10)).toEqual({
			items: [21, 22, 23, 24, 25],
			currentPage: 3,
			totalPages: 3,
			totalItems: 25,
			startIndex: 20,
			endIndex: 25,
		});

		const afterDelete = games.slice(0, 20);
		expect(paginateItems(afterDelete, 3, 10)).toEqual({
			items: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
			currentPage: 2,
			totalPages: 2,
			totalItems: 20,
			startIndex: 10,
			endIndex: 20,
		});

		expect(paginateItems(games, 1, 20).items).toHaveLength(20);
		expect(paginateItems(games, 2, 20).items).toEqual([21, 22, 23, 24, 25]);
		expect(paginateItems(games, 1, 50).items).toHaveLength(25);
		expect(paginateItems(games, 1, 100).items).toHaveLength(25);
		expect(games).toHaveLength(25);
	});
});
