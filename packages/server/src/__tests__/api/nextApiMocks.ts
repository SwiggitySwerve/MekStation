import type { NextApiRequest, NextApiResponse } from 'next';

type RequestParts = Partial<
  Pick<NextApiRequest, 'method' | 'query' | 'body' | 'headers'>
>;

/** What a route answered, read after the handler returns. */
export interface IRecordedAnswer<T = unknown> {
  statusCode: number;
  body: T | undefined;
  headers: Record<string, string | readonly string[]>;
}

/** A request (GET unless `parts` says otherwise) with a response that records its answer. */
export function mockReqRes<T = unknown>(
  parts: RequestParts = {},
): {
  readonly req: NextApiRequest;
  readonly res: NextApiResponse<T>;
  readonly result: IRecordedAnswer<T>;
} {
  const result: IRecordedAnswer<T> = {
    statusCode: 0,
    body: undefined,
    headers: {},
  };
  const res = {
    status(code: number) {
      result.statusCode = code;
      return this;
    },
    json(payload: T) {
      result.body = payload;
      return this;
    },
    setHeader(name: string, value: string | readonly string[]) {
      result.headers[name] = value;
      return this;
    },
  } as unknown as NextApiResponse<T>;
  return { req: createMockRequest(parts), res, result };
}

/** A response whose status, json and setHeader are Jest mocks. */
export interface IMockNextApiResponse extends NextApiResponse {
  status: jest.Mock;
  json: jest.Mock;
  setHeader: jest.Mock;
}

export function createMockResponse(): IMockNextApiResponse {
  const res: Partial<IMockNextApiResponse> = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    setHeader: jest.fn().mockReturnThis(),
  };
  return res as IMockNextApiResponse;
}

/** A GET request with nothing in it, except for `parts`. */
export function createMockRequest(parts: RequestParts = {}): NextApiRequest {
  return {
    method: 'GET',
    query: {},
    body: {},
    headers: {},
    ...parts,
  } as NextApiRequest;
}
