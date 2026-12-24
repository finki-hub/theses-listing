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
      filename: `${ORIGIN}/f${index}.js`,
      lineno: 1,
      message: '',
    });
  expect(sent).toHaveLength(10);
});

it('sanitizing drops exceptions it did not build', () => {
  startObserver();
  const frame = {
    colno: 1,
    filename: `${ORIGIN}/a.js`,
    function: 'a',
    lineno: 1,
  };
  for (const exception of [
    undefined,
    { type: 'Error', value: PRIVATE },
    { type: PRIVATE.concat(' '), value: 'Redacted' },
    { stacktrace: { frames: [] }, type: 'Error', value: 'Redacted' },
    {
      stacktrace: {
        frames: [{ ...frame, filename: `https://cdn.example/${PRIVATE}` }],
      },
      type: 'Error',
      value: 'Redacted',
    },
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
