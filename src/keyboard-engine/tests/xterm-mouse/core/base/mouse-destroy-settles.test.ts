import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { ReadableStreamWithEncoding } from '../../../../src/xterm-mouse/types/index.js';
import { Mouse } from '../../../../src/xterm-mouse/core/Mouse.js';

type FakeOutput = {
  write: (chunk: string) => boolean;
};

function makeFakeTTYStream(): ReadableStreamWithEncoding {
  // The fake implements the small surface TTYController touches (isTTY,
  // setRawMode, setEncoding, on/off, resume/pause); asserting the
  // EventEmitter avoids stubbing the full NodeJS.ReadStream interface.
  const fake = new EventEmitter() as ReadableStreamWithEncoding;
  fake.isTTY = true;
  fake.isRaw = false;
  let encoding: BufferEncoding | null = null;

  fake.setRawMode = (mode: boolean) => {
    fake.isRaw = mode;
    return fake;
  };
  fake.setEncoding = (enc: BufferEncoding) => {
    encoding = enc;
    return fake;
  };
  fake.readableEncoding = encoding;
  fake.resume = () => fake;
  fake.pause = () => fake;

  const originalOn = fake.on.bind(fake);
  const originalOff = fake.off.bind(fake);
  // EventEmitter's on/off are overloaded; the fake implements the generic
  // signature only, so assert the wrapper to the stream's declared type.
  fake.on = ((event: string, listener: (...args: unknown[]) => void) => {
    originalOn(event, listener);
    return fake;
  }) as typeof fake.on;
  fake.off = ((event: string, listener: (...args: unknown[]) => void) => {
    originalOff(event, listener);
    return fake;
  }) as typeof fake.off;
  return fake;
}

function makeMouse(): Mouse {
  const input = makeFakeTTYStream();
  // TTYController only calls write() on the output stream.
  const output: FakeOutput = { write: () => true };
  const mouse = new Mouse({
    inputStream: input,
    outputStream: output as unknown as NodeJS.WriteStream,
  });
  mouse.enable();
  return mouse;
}

function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** Fail fast instead of letting a parked wait hang the test suite. */
async function settlesWithin<T>(promise: Promise<T>, ms = 500): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('pending wait did not settle')),
          ms,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

let mouse: Mouse;

beforeEach(() => {
  mouse = makeMouse();
});

afterEach(() => {
  // Idempotent; tests that already destroyed still pass.
  mouse.destroy();
});

describe('Mouse.destroy settles pending waits', () => {
  test('eventsOf: a parked next() rejects', async () => {
    const iterator = mouse.eventsOf('click');
    const pending = iterator.next();
    await tick();

    mouse.destroy();

    await expect(settlesWithin(pending)).rejects.toThrow(/destroyed/i);
  });

  test('eventsOf: next() after destroy rejects immediately', async () => {
    mouse.destroy();

    const iterator = mouse.eventsOf('click');
    await expect(settlesWithin(iterator.next())).rejects.toThrow(/destroyed/i);
  });

  test('stream: next() after destroy rejects immediately', async () => {
    mouse.destroy();

    const iterator = mouse.stream();
    await expect(settlesWithin(iterator.next())).rejects.toThrow(/destroyed/i);
  });

  test('debouncedMoveEvents: next() after destroy rejects immediately', async () => {
    mouse.destroy();

    const iterator = mouse.debouncedMoveEvents({ interval: 16 });
    await expect(settlesWithin(iterator.next())).rejects.toThrow(/destroyed/i);
  });

  test('stream: a parked next() rejects', async () => {
    const iterator = mouse.stream();
    const pending = iterator.next();
    await tick();

    mouse.destroy();

    await expect(settlesWithin(pending)).rejects.toThrow(/destroyed/i);
  });

  test('debouncedMoveEvents: a parked next() rejects', async () => {
    const iterator = mouse.debouncedMoveEvents({ interval: 16 });
    const pending = iterator.next();
    await tick();

    mouse.destroy();

    await expect(settlesWithin(pending)).rejects.toThrow(/destroyed/i);
  });

  test('waitForClick: created after destroy rejects immediately', async () => {
    mouse.destroy();

    await expect(
      settlesWithin(mouse.waitForClick({ timeout: 60_000 })),
    ).rejects.toThrow(/destroyed/i);
  });

  test('waitForInput: created after destroy rejects immediately', async () => {
    mouse.destroy();

    await expect(
      settlesWithin(mouse.waitForInput({ timeout: 60_000 })),
    ).rejects.toThrow(/destroyed/i);
  });

  test('getMousePosition: created after destroy rejects immediately', async () => {
    mouse.destroy();

    await expect(
      settlesWithin(mouse.getMousePosition({ timeout: 60_000 })),
    ).rejects.toThrow(/destroyed/i);
  });

  test('waitForClick: rejects without waiting for the timeout', async () => {
    const pending = mouse.waitForClick({ timeout: 60_000 });
    await tick();

    mouse.destroy();

    await expect(settlesWithin(pending)).rejects.toThrow(/destroyed/i);
  });

  test('waitForInput: rejects without waiting for the timeout', async () => {
    const pending = mouse.waitForInput({ timeout: 60_000 });
    await tick();

    mouse.destroy();

    await expect(settlesWithin(pending)).rejects.toThrow(/destroyed/i);
  });

  test('getMousePosition: rejects without waiting for the timeout', async () => {
    const pending = mouse.getMousePosition({ timeout: 60_000 });
    await tick();

    mouse.destroy();

    await expect(settlesWithin(pending)).rejects.toThrow(/destroyed/i);
  });

  test('a for-await loop exits instead of hanging', async () => {
    const loop = (async () => {
      for await (const _event of mouse.eventsOf('click')) {
        // No events are emitted.
      }
    })();
    await tick();

    mouse.destroy();

    await expect(settlesWithin(loop)).rejects.toThrow(/destroyed/i);
  });

  test('return() settles after the parked next() rejects', async () => {
    const iterator = mouse.eventsOf('click');
    const pending = iterator.next();
    await tick();

    mouse.destroy();
    const returned = iterator.return(undefined);

    await expect(settlesWithin(pending)).rejects.toThrow(/destroyed/i);
    await expect(settlesWithin(returned)).resolves.toBeDefined();
  });

  test('a user abort signal still settles the wait', async () => {
    const controller = new AbortController();
    const iterator = mouse.eventsOf('click', { signal: controller.signal });
    const pending = iterator.next();
    await tick();

    controller.abort();

    await expect(settlesWithin(pending)).rejects.toThrow(/aborted/i);
  });

  test('destroy is idempotent', () => {
    expect(() => {
      mouse.destroy();
      mouse.destroy();
    }).not.toThrow();
  });
});
