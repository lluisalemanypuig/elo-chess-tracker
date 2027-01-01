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

export const PAGE_SIZES = [10, 20, 50, 100] as const;

export type PageSize = (typeof PAGE_SIZES)[number];

export const DEFAULT_PAGE_SIZE: PageSize = 10;

export interface PageSlice<T> {
	items: T[];
	currentPage: number;
	totalPages: number;
	totalItems: number;
	startIndex: number;
	endIndex: number;
}

export function parsePageSize(value: string): PageSize {
	const parsed = Number(value);
	for (const size of PAGE_SIZES) {
		if (parsed === size) {
			return size;
		}
	}
	return DEFAULT_PAGE_SIZE;
}

export function getTotalPages(totalItems: number, pageSize: PageSize): number {
	if (totalItems <= 0) {
		return 1;
	}
	return Math.ceil(totalItems / pageSize);
}

export function clampPage(
	page: number,
	totalItems: number,
	pageSize: PageSize,
): number {
	const totalPages = getTotalPages(totalItems, pageSize);
	if (!Number.isFinite(page)) {
		return page === Infinity ? totalPages : 1;
	}
	const intPage = Math.trunc(page);
	if (intPage < 1) {
		return 1;
	}
	if (intPage > totalPages) {
		return totalPages;
	}
	return intPage;
}

export function paginateItems<T>(
	items: readonly T[],
	page: number,
	pageSize: PageSize,
): PageSlice<T> {
	const totalItems = items.length;
	const totalPages = getTotalPages(totalItems, pageSize);
	const currentPage = clampPage(page, totalItems, pageSize);
	const startIndex = (currentPage - 1) * pageSize;
	const endIndex = Math.min(startIndex + pageSize, totalItems);

	return {
		items: items.slice(startIndex, endIndex),
		currentPage,
		totalPages,
		totalItems,
		startIndex,
		endIndex,
	};
}
