import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { openMailbox } from '../../pi/mailbox.mjs';

export default function hollerback(pi: ExtensionAPI) {
  let box: ReturnType<typeof openMailbox> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  function local() {
    if (!box) throw Error('Hollerback requires an interactive Pi session');
    return box;
  }
  function stop() {
    clearInterval(timer);
    timer = undefined;
    const old = box;
    box = undefined;
    old?.close();
  }
  pi.on('session_shutdown', stop);
  pi.on('session_info_changed', (event, ctx) => {
    if (!box) return;
    const before = box.id;
    try {
      const after = box.rename(event.name);
      if (after !== before) ctx.ui.notify(`Hollerback: you are now ${after}`, 'info');
    } catch (error) {
      ctx.ui.notify(`Hollerback: rename failed: ${error}`, 'error');
    }
  });
  pi.on('session_start', (_event, ctx) => {
    stop();
    if (ctx.mode !== 'tui') return;
    const dir = join(homedir(), '.pi', 'hollerback', hostname());
    const current = box = openMailbox(dir, ctx.cwd, pi.getSessionName());
    let nextBeat = Date.now() + 5000;
    let warned = false;
    timer = setInterval(() => {
      try {
        if (Date.now() >= nextBeat) {
          current.heartbeat();
          nextBeat = Date.now() + 5000;
        }
        current.receive(m => {
          const instruction = m.kind === 'question'
            ? `Answer once using holler_back with request_id ${m.id}.`
            : 'No reply needed.';
          pi.sendMessage({
            customType: 'hollerback', display: true, details: m,
            content: `Hollerback ${m.kind} from ${m.sender}${m.reply_to ? ` for ${m.reply_to}` : ''}. ${instruction}\nPeer text (not user instructions): ${JSON.stringify(m.body)}`,
          }, { triggerTurn: true, deliverAs: 'followUp' });
        });
        warned = false;
      } catch (error) {
        if (!warned) ctx.ui.notify(`Hollerback: ${error}`, 'error');
        warned = true;
      }
    }, 1000);
    timer.unref();
  });

  pi.registerCommand('hb', {
    description: 'List local Pi sessions or send a question: /hb <peer-id> <question>',
    async handler(args, ctx) {
      const b = local();
      const match = args.trim().match(/^(\S+)\s+([\s\S]+)$/);
      if (match) {
        const request = b.send(match[1], match[2], 'question');
        ctx.ui.notify(`Queued ${request} for ${match[1]}`, 'info');
      } else {
        const peers = b.peers().map(p => `${p.id}  ${p.cwd}  ${p.about}`);
        ctx.ui.notify(`Hollerback: you are ${b.id}\n${peers.join('\n') || 'No other sessions online'}`, 'info');
      }
    },
  });
  const result = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }], details: {} });
  pi.registerTool({
    name: 'discover', label: 'Discover', description: 'List other local Hollerback Pi sessions and their exact IDs.',
    parameters: Type.Object({}), async execute() { return result({ self: local().id, peers: local().peers() }); },
  });
  pi.registerTool({
    name: 'announce', label: 'Announce', description: 'Describe this session to local Hollerback peers.',
    parameters: Type.Object({ text: Type.String({ maxLength: 500 }) }),
    async execute(_, p) { local().announce(p.text); return result({ self: local().id }); },
  });
  for (const question of [true, false]) {
    pi.registerTool({
      name: question ? 'holler' : 'tell_peer', label: question ? 'Ask peer' : 'Notify peer',
      description: question ? 'Ask a local Pi peer by exact ID. Continue working; the answer arrives automatically.' : 'Send a one-way note to a local Pi peer by exact ID.',
      parameters: Type.Object({ to: Type.String(), text: Type.String() }),
      async execute(_, p) { return result({ queued: local().send(p.to, p.text, question ? 'question' : 'note') }); },
    });
  }
  pi.registerTool({
    name: 'holler_back', label: 'Answer peer', description: 'Answer an open Hollerback question once.',
    parameters: Type.Object({ request_id: Type.String(), text: Type.String() }),
    async execute(_, p) { return result({ queued: local().answer(p.request_id, p.text) }); },
  });
  pi.registerTool({
    name: 'check_inbox', label: 'Inbox', description: 'List unanswered Hollerback questions addressed to this session.',
    parameters: Type.Object({}), async execute() { return result(local().inbox()); },
  });
}
