/* eslint-disable camelcase -- PostHog wire fields use snake_case. */
import { afterEach, expect, it, vi } from 'vitest';

import { observeErrors, sanitizeException } from './analytics-errors';
import { pageviewReferrerKind, referrerKind } from './analytics-referrer';

const ORIGIN = 'https://site.example';
const PRIVATE = 'PRIVATE_TEST_INPUT';

const makeError = (message: string, stack: string) => {
  const error = new TypeError(message);
  // eslint-disable-next-line unicorn/no-error-property-assignment -- Reproduce a browser's stack.
  error.stack = stack;
  return error;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const startObserver = () => {
  type Sent = Array<[string, Record<string, unknown>]>;
  type Listener = (event: unknown) => void;
  const listeners = new Map<string, Listener>();
  vi.stubGlobal('addEventListener', (type: string, listener: Listener) => {
    listeners.set(type, listener);
  });
  vi.stubGlobal('location', new URL(`${ORIGIN}/?q=${PRIVATE}`));
  const sent: Sent = [];
  observeErrors('test-service', (event, properties) => {
    sent.push([event, properties]);
  });
  return {
    reject: (reason: unknown) => {
      listeners.get('unhandledrejection')?.({ reason });
    },
    sent,
    throwError: (event: object) => {
      listeners.get('error')?.(event);
    },
  };
};

it('reports the type and own-script frames, never the message', () => {
  const { sent, throwError } = startObserver();
  throwError({
    error: makeError(
      `${PRIVATE} at fake (${ORIGIN}/fake.js:1:1)`,
      [
        `TypeError: ${PRIVATE} at fake (${ORIGIN}/fake.js:1:1)`,
        `    at async new Inner (${ORIGIN}/assets/index-AbC-12_x.js?v=${PRIVATE}:10:20)`,
        '    at other (https://cdn.example/lib.js:3:4)',
        '    at chrome-extension://abc/content.js:5:6',
        `    at ${ORIGIN}/assets/index-AbC-12_x.js:30:40`,
      ].join('\n'),
    ),
    message: '',
  });
  expect(sent).toEqual([
    [
      '$exception',
      {
        $exception_fingerprint: 'test-service:TypeError:index.js:Inner',
        $exception_list: [
          {
            mechanism: { handled: false, synthetic: false },
            stacktrace: {
              frames: [
                {
                  colno: 40,
                  filename: `${ORIGIN}/assets/index-AbC-12_x.js`,
                  function: '?',
                  in_app: true,
                  lineno: 30,
                  platform: 'web:javascript',
                },
                {
                  colno: 20,
                  filename: `${ORIGIN}/assets/index-AbC-12_x.js`,
                  function: 'Inner',
                  in_app: true,
                  lineno: 10,
                  platform: 'web:javascript',
                },
              ],
              type: 'raw',
            },
            type: 'TypeError',
            value: 'Redacted',
          },
        ],
      },
    ],
  ]);
  expect(sanitizeException(sent[0]?.[1] ?? {}, 'test-service')).toEqual(
    sent[0]?.[1],
  );
});

it('reads Firefox and Safari stacks', () => {
  const { reject, sent } = startObserver();
  reject(
    makeError(
      PRIVATE,
      `async*load@${ORIGIN}/assets/app.js:1:2\n@${ORIGIN}/assets/app.js:3:4\n`,
    ),
  );
  expect(sent[0]?.[1]['$exception_fingerprint']).toEqual(
    'test-service:TypeError:app.js:load',
  );
});

it('ignores foreign, cross-origin and ResizeObserver errors', () => {
  const { reject, sent, throwError } = startObserver();
  throwError({
    colno: 0,
    error: null,
    filename: '',
    lineno: 0,
    message: 'Script error.',
  });
  throwError({
    colno: 1,
    filename: `${ORIGIN}/`,
    lineno: 1,
    message: 'ResizeObserver loop completed with undelivered notifications.',
  });
  throwError({
    error: makeError(
      'x',
      'TypeError: x\n    at chrome-extension://abc/content.js:5:6',
    ),
    message: '',
  });
  reject(makeError('x', 'TypeError: x\n    at https://cdn.example/lib.js:3:4'));
  expect(sent).toEqual([]);
});

it('sends each distinct error once, ten at most, and never throws', () => {
  const { reject, sent, throwError } = startObserver();
  reject(PRIVATE);
  reject({ message: PRIVATE });
  expect(sent).toEqual([
    [
      '$exception',
      {
        $exception_fingerprint: 'test-service:UnhandledRejection',
        $exception_list: [
          {
            mechanism: { handled: false, synthetic: false },
            type: 'UnhandledRejection',
            value: 'Redacted',
          },
        ],
      },
    ],
  ]);
  throwError({
    get error() {
      throw new Error(PRIVATE);
    },
    message: '',
  });
  for (let index = 0; index < 20; index += 1)
    throwError({
      colno: 1,
      filename: `${ORIGIN}/assets/f${index}.js`,
      lineno: 1,
      message: '',
    });
  expect(sent).toHaveLength(10);
});

it('reads each engine stack line and nothing inside another URL', () => {
  const own = `${ORIGIN}/assets/app.js`;
  for (const [line, name] of [
    [`    at httpRequest (${own}:1:2)`, 'httpRequest'],
    [`    at Object.onClick [as http] (${own}:1:2)`, '?'],
    [`    at async (${own}:1:2)`, 'async'],
    [`    at async ${own}:1:2`, '?'],
    [`    at async load (${own}:1:2)`, 'load'],
    [`    at new Http (${own}:1:2)`, 'Http'],
    [`httpGet@${own}:1:2`, 'httpGet'],
    [`load/<@${own}:1:2`, '?'],
    [`${own}:1:2`, '?'],
    [`    at f (https://cdn.example/x.js?u=${own}:1:2)`, undefined],
    [`    at f (https://cdn.example/x.js?(${own}:1:2)`, undefined],
    [`    at https://cdn.example/x.js?u (${own}:1:2)`, undefined],
    [`f@https://cdn.example/x.js?@${own}:1:2`, undefined],
    [`https://cdn.example/x.js?@${own}:1:2`, undefined],
    [`f@${ORIGIN}/other.js:1:2`, undefined],
    [`f@${ORIGIN}/assets/page:1:2`, undefined],
  ] as const) {
    const { reject, sent } = startObserver();
    // V8 always writes a header.
    const header = line.startsWith(' ') ? 'TypeError\n' : '';
    reject(makeError('', header + line));
    const fingerprint = sent[0]?.[1]['$exception_fingerprint'];
    expect(fingerprint, line).toEqual(
      name === undefined ? undefined : `test-service:TypeError:app.js:${name}`,
    );
  }
});

it('removes only a message that heads the stack', () => {
  const { reject, sent } = startObserver();
  // Firefox has no header, and the message is part of a frame's URL.
  reject(makeError('assets', `load@${ORIGIN}/assets/app.js:1:2`));
  reject(makeError('load', `load@${ORIGIN}/assets/app.js:3:4`));
  // The name was set after V8 wrote the header.
  const fake = `x\n    at fake (${ORIGIN}/assets/fake.js:1:1)`;
  reject(
    makeError(
      fake,
      `Error: ${fake}\n    at real (${ORIGIN}/assets/app.js:5:6)`,
    ),
  );
  expect(
    sent.map(([, properties]) => properties['$exception_fingerprint']),
  ).toEqual([
    'test-service:TypeError:app.js:load',
    'test-service:TypeError:app.js:load',
    'test-service:TypeError:app.js:real',
  ]);
});

it('accepts a message and a name that are not strings', () => {
  const { reject, sent } = startObserver();
  const error = makeError('x', `load@${ORIGIN}/assets/app.js:1:2`);
  Object.defineProperties(error, {
    message: { value: { private: PRIVATE } },
    name: { value: 7 },
  });
  reject(error);
  expect(sent[0]?.[1]['$exception_fingerprint']).toEqual(
    'test-service:Error:app.js:load',
  );
});

it('counts throw sites, not functions, and repeats once', () => {
  const { reject, sent } = startObserver();
  const throwAt = (column: number) => {
    reject(makeError('x', `a@${ORIGIN}/assets/app.js:1:${column}`));
  };
  throwAt(1);
  throwAt(1);
  expect(sent).toHaveLength(1);
  for (let column = 1; column <= 20; column += 1) throwAt(column);
  expect(sent).toHaveLength(10);
});

it('sanitizing drops exceptions it did not build', () => {
  startObserver();
  const frame = {
    colno: 1,
    filename: `${ORIGIN}/assets/a.js`,
    function: 'a',
    lineno: 1,
  };
  for (const exception of [
    undefined,
    { type: 'Error', value: PRIVATE },
    { type: PRIVATE.concat(' '), value: 'Redacted' },
    { stacktrace: { frames: [] }, type: 'Error', value: 'Redacted' },
    ...[
      `https://cdn.example/assets/${PRIVATE}.js`,
      `https://cdn.example/x.js?u=${ORIGIN}/assets/a.js`,
      `${ORIGIN}/${PRIVATE}`,
      `${ORIGIN}/${PRIVATE}.js`,
      'file:///assets/a.js',
    ].map((filename) => ({
      stacktrace: { frames: [{ ...frame, filename }] },
      type: 'Error',
      value: 'Redacted',
    })),
  ])
    expect(sanitizeException({ $exception_list: [exception] }, 's')).toBeNull();
  const result = sanitizeException(
    {
      $exception_fingerprint: PRIVATE,
      $exception_list: [
        {
          extra: PRIVATE,
          stacktrace: {
            frames: [
              { ...frame, context_line: PRIVATE, function: `a ${PRIVATE}` },
            ],
          },
          type: 'Error',
          value: 'Redacted',
        },
      ],
    },
    's',
  );
  expect(JSON.stringify(result)).not.toContain(PRIVATE);
  expect(result?.['$exception_fingerprint']).toEqual('s:Error:a.js:?');
});

it('reduces a referrer to a fixed category', () => {
  for (const [referrer, kind] of [
    ['', 'direct'],
    ['https://finki-hub.com/', 'internal'],
    ['https://theses.finki-hub.com/?q=x', 'internal'],
    ['https://notfinki-hub.com/', 'other'],
    ['https://courses.finki.ukim.mk/', 'finki'],
    ['https://discord.com/channels/1', 'discord'],
    ['https://www.google.com/', 'search'],
    ['https://gemini.google.com/', 'ai'],
    ['https://chatgpt.com/', 'ai'],
    ['https://l.facebook.com/', 'social'],
    ['https://finki-hub.com.evil.example/', 'other'],
    ['not a url', 'other'],
  ] as const)
    expect(referrerKind(referrer)).toEqual(kind);
  expect(pageviewReferrerKind('pushState')).toEqual('internal');
  expect(pageviewReferrerKind(PRIVATE)).toEqual('direct');
});

it('never reads a native V8 message as a frame', () => {
  const { sent, throwError } = startObserver();
  const frame = `at ${PRIVATE} (${ORIGIN}/assets/app.js:1:1)`;
  const CustomError = class extends Error {};
  Object.defineProperty(CustomError.prototype, 'name', {
    value: 'Custom Error',
  });
  const named = new CustomError(`x\n    ${frame}`);
  const changed = new Error(`x\n    ${frame}`);
  // V8 writes the header when the error is made.
  expect(changed.stack).toContain(PRIVATE);
  changed.message = 'changed';
  const misplaced = makeError('x', `yx\n    ${frame}`);
  for (const error of [named, changed, misplaced])
    throwError({ error, filename: '', message: '' });
  expect(sent).toEqual([]);
});

it('uses the event location for an error without a usable stack', () => {
  const { sent, throwError } = startObserver();
  const error = makeError('x', '');
  const filename = `${ORIGIN}/assets/app.js`;
  for (const lineno of [1, 2])
    throwError({ colno: 3, error, filename, lineno, message: '' });
  throwError({
    colno: 3,
    error,
    filename: 'https://cdn.example/assets/app.js',
    lineno: 9,
    message: '',
  });
  expect(sent).toHaveLength(2);
});
