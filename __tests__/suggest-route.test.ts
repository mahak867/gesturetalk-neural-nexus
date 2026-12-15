// @vitest-environment node
// The public demo has no Ollama server, so the app must learn that and hide the AI option.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function getAvailability(fetchImpl: () => Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(fetchImpl));
  const { GET } = await import('../app/api/suggest/route');
  return (await (await GET()).json()) as { available: boolean };
}

describe('/api/suggest availability', () => {
  it('reports unavailable when no Ollama server answers', async () => {
    expect(await getAvailability(() => Promise.reject(new Error('ECONNREFUSED')))).toEqual({ available: false });
  });

  it('reports available when Ollama answers', async () => {
    expect(await getAvailability(() => Promise.resolve(new Response('{"models":[]}', { status: 200 })))).toEqual({ available: true });
  });

  it('reports unavailable when Ollama answers with an error', async () => {
    expect(await getAvailability(() => Promise.resolve(new Response('', { status: 500 })))).toEqual({ available: false });
  });
});
