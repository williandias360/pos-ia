export interface MemoryHttpResponse {
  status: number;
  body: Record<string, unknown>;
}

export type QueryInput =
  | string
  | Record<string, string | number | undefined>;

function queryString(query: QueryInput): string {
  if (typeof query === "string") {
    return query;
  }

  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }

  return params.toString();
}

async function toResponse(response: Response): Promise<MemoryHttpResponse> {
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

export async function postMemory(
  baseUrl: string,
  body: unknown,
  options: { raw?: boolean } = {},
): Promise<MemoryHttpResponse> {
  const response = await fetch(`${baseUrl}/memories`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: options.raw ? String(body) : JSON.stringify(body),
  });

  return toResponse(response);
}

export async function getMemories(
  baseUrl: string,
  query: QueryInput,
): Promise<MemoryHttpResponse> {
  const response = await fetch(`${baseUrl}/memories?${queryString(query)}`);

  return toResponse(response);
}

export async function deleteMemory(
  baseUrl: string,
  memoryId: string,
  query: QueryInput,
): Promise<MemoryHttpResponse> {
  const response = await fetch(
    `${baseUrl}/memories/${encodeURIComponent(memoryId)}?${queryString(query)}`,
    { method: "DELETE" },
  );

  return toResponse(response);
}
