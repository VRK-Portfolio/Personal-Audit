const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  listen: vi.fn(),
}));

vi.mock('@nestjs/core', () => ({ NestFactory: { create: mocks.create } }));
vi.mock('./app.module.js', () => ({ AppModule: class {} }));
vi.mock('./common/filters/http-exception.filter.js', () => ({ ApiExceptionFilter: class {} }));

describe('Server entrypoint', () => {
  it('finishes importing before the intercepted listen call completes', async () => {
    vi.resetModules();
    let finishListening!: () => void;
    mocks.listen.mockReturnValue(new Promise<void>((resolve) => {
      finishListening = resolve;
    }));
    mocks.create.mockResolvedValue({
      useGlobalPipes: vi.fn(),
      enableCors: vi.fn(),
      use: vi.fn(),
      useGlobalFilters: vi.fn(),
      listen: mocks.listen,
    });

    let imported = false;
    const importPromise = import('./main.js').then(() => {
      imported = true;
    });
    try {
      await vi.waitFor(() => expect(mocks.listen).toHaveBeenCalled());
      await vi.waitFor(() => expect(imported).toBe(true), { timeout: 500 });
    } finally {
      finishListening();
      await importPromise;
    }
  });
});
