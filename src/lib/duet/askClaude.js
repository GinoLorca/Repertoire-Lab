// One request to Claude from the coach's own browser, with the coach's own
// key (settings.anthropicKey, the one Scan uses): a written review put in
// words for a student (lib/duet/rewrite). The answer comes whole or not at
// all: one that was refused, or cut off, is an error with words to show.
// (lib/vision has the calls that read pictures.)

import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-opus-5-6';
const CEILING_MS = 10 * 60e3; // (an answer cut off near its end is paid for all the same; Stop is there meanwhile)

export class AskError extends Error {
  constructor(say, code = '') { super(say); this.code = code; } // code: 'key' (the key itself), 'cancelled'
}

// An error from the call, as words for the coach.
export function askProblem(err) {
  if (err instanceof AskError) return err;
  const raw = String(err?.message ?? err);
  if (err instanceof Anthropic.AuthenticationError) return new AskError('That Claude key isn’t valid. Copy it again from the Claude Console.', 'key');
  if (/credit balance|billing/i.test(raw)) return new AskError('Your Anthropic account needs credit before Claude can write.');
  if (/retention/i.test(raw)) return new AskError('This Claude model needs your Anthropic account’s normal 30-day data retention, and the account is set to keep nothing.');
  if (err instanceof Anthropic.PermissionDeniedError || err instanceof Anthropic.NotFoundError) return new AskError('This key can’t use the Claude model that rewrites reviews. Check it in the Claude Console.', 'key');
  if (err instanceof Anthropic.RateLimitError) return new AskError('Your Anthropic account has reached its limit for the moment. Wait a minute and try again.');
  if (err instanceof Anthropic.APIConnectionError) return new AskError('Claude couldn’t be reached. Check the internet connection and try again.');
  if (err?.status >= 500 || /overloaded/i.test(raw)) return new AskError('Claude is very busy right now. Try again in a minute.');
  if (err instanceof Anthropic.BadRequestError) {
    const why = String(err.error?.error?.message ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    return new AskError(`Claude turned the request down${why ? `: ${why}` : '. Try again.'}`);
  }
  return new AskError('Something went wrong while Claude was writing. Try again.');
}

// The answer's text. onText(n): how many characters have come so far.
export async function askClaude({ apiKey, system, user }, { signal, onText } = {}) {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const request = {
    model: MODEL,
    max_tokens: 16000, // the thinking and the answer together
    output_config: { effort: 'medium' },
    system,
    messages: [{ role: 'user', content: user }],
  };
  const ac = new AbortController();
  const cancel = () => ac.abort();
  const timer = setTimeout(cancel, CEILING_MS);
  signal?.addEventListener('abort', cancel);
  if (signal?.aborted) cancel();
  const read = async (stream) => {
    let n = 0;
    stream.on('text', (delta) => { n += delta.length; onText?.(n); });
    return stream.finalMessage();
  };
  let message;
  try {
    try {
      // (asked again on another Claude model, in the same call, should this one decline)
      message = await read(client.beta.messages.stream({ ...request, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal: ac.signal }));
    } catch (err) {
      if (!(err instanceof Anthropic.BadRequestError) || /credit balance|billing|retention/i.test(String(err.message))) throw err;
      message = await read(client.messages.stream(request, { signal: ac.signal }));
    }
  } catch (err) {
    if (signal?.aborted) throw new AskError('', 'cancelled');
    if (ac.signal.aborted) throw new AskError('Claude took too long to answer. Try again.');
    throw askProblem(err);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
  if (message.stop_reason === 'refusal') throw new AskError('Claude declined to rewrite this one. Try again, or change the original’s words yourself.');
  if (message.stop_reason === 'max_tokens') throw new AskError('The answer was cut off before its end. Try again.');
  return message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
}
