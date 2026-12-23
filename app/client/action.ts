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

import { Route } from '@common/api/routes';
import {
	EmptySchema,
	StringSchema,
	methodTypeOf,
	outputSchemaOf,
} from '@common/api/schemas-endpoints';
import { InputTypeOf, OutputTypeOf } from '@common/api/types';
import { isDefined } from '@common/utils/is-defined';

type ResponseResultError = {
	message: string;
	statusCode: number;
	status: 'error';
};

type ResponseResult<T> =
	| ResponseResultError
	| {
			value: T;
			status: 'success';
	  };

interface ActionParams<T extends Route> {
	route: T;
	body?: InputTypeOf<T> | undefined | null;
	query?: InputTypeOf<T> | undefined | null;
}

export async function serverCall<T extends Route>({
	route,
	body = null,
	query = null,
}: ActionParams<T>): Promise<ResponseResult<OutputTypeOf<T>>> {
	const method = methodTypeOf(route);
	console.log(`Method type: ${method}`);

	let requestUrl: string = route;
	if (method === 'GET' && isDefined(query)) {
		const searchParams = new URLSearchParams();
		for (const [key, value] of Object.entries(query)) {
			searchParams.append(key, String(value));
		}
		const queryString = searchParams.toString();
		if (queryString !== '') {
			requestUrl += `?${queryString}`;
		}
	}

	const request: RequestInit = {
		method,
		headers: { 'Content-type': 'application/json; charset=UTF-8' },
	};
	if (method === 'POST' && isDefined(body)) {
		request.body = JSON.stringify(body, null, '');
	}
	const response = await fetch(requestUrl, request);

	if (response.status >= 400) {
		const msg = await response.text();
		return {
			message: msg,
			statusCode: response.status,
			status: 'error',
		};
	}

	const schemaObject = outputSchemaOf(route);
	if (schemaObject === EmptySchema) {
		return {
			value: {} as OutputTypeOf<T>,
			status: 'success',
		};
	}

	if (schemaObject === StringSchema) {
		const str = await response.text();
		return {
			// TODO: eventually, remove the type assertion so that typescript
			// figures out on its own that the type of parse.data is correct
			value: str as OutputTypeOf<T>,
			status: 'success',
		};
	}

	const jsonText = await response.json();
	const parse = schemaObject.safeParse(jsonText);
	if (!parse.success) {
		return {
			message: `Failed to parse schema at route '${route}'. Reason: ${parse.error}`,
			statusCode: 900,
			status: 'error',
		};
	}
	return {
		// TODO: eventually, remove the type assertion so that typescript
		// figures out on its own that the type of parse.data is correct
		value: parse.data as OutputTypeOf<T>,
		status: 'success',
	};
}

export function messageFromResponse(response: ResponseResultError): string {
	return `${response.status} -- ${response.statusCode}\nMessage: '${response.message}'`;
}
