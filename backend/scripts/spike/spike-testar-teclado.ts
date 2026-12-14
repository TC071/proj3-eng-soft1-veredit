/**
 * Spike D01, pergunta 003: teclado pt-BR de ponta a ponta (conversão do frontend → WebSocket →
 * CDP → página). Usa a mesma função `decideKey` da tela, simulando o que um teclado ABNT2 no
 * Chrome gera (tecla morta + letra para "ã", "ô", "à"; Ctrl+V vira o evento paste).
 * Ao receber F2, a página data: navega para about:blank#<valores> (o hash de uma página data: não
 * muda), e a URL volta pelo aviso "navigated".
 * Uso: npx tsx scripts/spike/spike-testar-teclado.ts
 */
import { decideKey, KeyLike } from '../../../frontend/src/spike/remoteInput';
import { api, login, saveResult, sleep, SpikeChannel } from './spikeClient';

const PAGE =
  'data:text/html;charset=utf-8,' +
  encodeURIComponent(`<!doctype html><html><body style="margin:0;font:18px sans-serif">
<input id="a" style="position:absolute;left:20px;top:20px;width:500px;height:30px">
<textarea id="b" style="position:absolute;left:20px;top:80px;width:500px;height:120px"></textarea>
<input id="c" style="position:absolute;left:20px;top:230px;width:500px;height:30px">
<script>
document.addEventListener('keydown',function(e){if(e.key==='F2'){e.preventDefault();
location.href='about:blank#'+encodeURIComponent(JSON.stringify({a:a.value,b:b.value,c:c.value,foco:document.activeElement&&document.activeElement.id}))}});
</script></body></html>`);

type Step = Partial<KeyLike> & { key: string };
const k = (key: string, extra: Partial<KeyLike> = {}): Step => ({ key, code: '', keyCode: 0, ...extra });

/** O que o Chrome no Windows com teclado ABNT2 entrega para cada caractere. */
function typed(text: string): Step[] {
  const out: Step[] = [];
  for (const ch of text) {
    if ('ãõ'.includes(ch)) out.push(k('Dead', { code: 'Quote' }));
    if ('ôê'.includes(ch)) out.push(k('Dead', { code: 'Quote', shiftKey: true }));
    if ('àá'.includes(ch) && ch === 'à') out.push(k('Dead', { code: 'BracketLeft', shiftKey: true }));
    if (ch === 'é') out.push(k('Dead', { code: 'BracketLeft' }));
    const upper = ch !== ch.toLowerCase();
    out.push(k(ch, { code: ch === ' ' ? 'Space' : ch === 'ç' ? 'Semicolon' : 'KeyX', keyCode: ch === ' ' ? 32 : ch === 'ç' ? 186 : ch.toUpperCase().charCodeAt(0), shiftKey: upper }));
  }
  return out;
}

async function main() {
  const token = await login();
  await api.close(token);
  const opened = await api.open(token, PAGE);
  if (opened.status !== 201) throw new Error(`abrir sessão: ${opened.status}`);
  const channel = await SpikeChannel.connect(token);
  await sleep(1200);

  let localOnly = 0;
  const press = async (step: Step) => {
    const e = { code: '', keyCode: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...step } as KeyLike;
    for (const action of ['down', 'up'] as const) {
      const d = decideKey(e, action);
      if (d.kind === 'send') channel.send(d.message);
      else if (action === 'down') localOnly++;
    }
    await sleep(15);
  };

  // Foco no campo A
  channel.send({ type: 'mouse', action: 'down', x: 100, y: 35, button: 'left', clickCount: 1 });
  channel.send({ type: 'mouse', action: 'up', x: 100, y: 35, button: 'left', clickCount: 1 });
  await sleep(200);
  for (const s of typed('ç ã é ô à')) await press(s);
  for (const s of typed('Ax')) await press(s); // Shift + A
  await press(k('Backspace', { code: 'Backspace', keyCode: 8 }));
  await press(k('Tab', { code: 'Tab', keyCode: 9 })); // foco vai para o textarea
  for (const s of typed('linha1')) await press(s);
  await press(k('Enter', { code: 'Enter', keyCode: 13 }));
  for (const s of typed('linha2 ')) await press(s);
  // Ctrl+V: a tela deixa local e manda o texto do evento paste
  await press(k('v', { code: 'KeyV', keyCode: 86, ctrlKey: true }));
  channel.send({ type: 'text', text: 'colado: ação, maçã, pão' });
  await sleep(100);
  await press(k('Tab', { code: 'Tab', keyCode: 9 })); // campo C
  for (const s of typed('abc')) await press(s);
  await press(k('a', { code: 'KeyA', keyCode: 65, ctrlKey: true })); // Ctrl+A seleciona tudo
  for (const s of typed('Z')) await press(s);
  await sleep(300);
  await press(k('F2', { code: 'F2', keyCode: 113 }));
  await sleep(800);

  const last = [...channel.notices].reverse().find((n) => n.type === 'navigated' && n.url.includes('#'));
  const values = last ? JSON.parse(decodeURIComponent(last.url.split('#')[1])) : null;
  const expected = { a: 'ç ã é ô àA', b: 'linha1\nlinha2 colado: ação, maçã, pão', c: 'Z', foco: 'c' };

  // Site real: busca da Wikipédia com acentos; o termo volta na URL dos resultados
  channel.send({ type: 'navigate', url: 'https://pt.wikipedia.org/w/index.php?search=&fulltext=1&ns0=1' });
  await channel.waitNotice((n) => n.type === 'navigated' && n.url.includes('wikipedia'), 20000);
  await sleep(3500);
  // Campo de busca da página de resultados recebe o foco com Tab até ele? Mais estável: clicar via JS não existe aqui,
  // então usa o atalho de acesso da Wikipédia (Alt+Shift+F foca a busca no Chrome)
  await press(k('F', { code: 'KeyF', keyCode: 70, altKey: true, shiftKey: true }));
  await sleep(300);
  for (const s of typed('ação maçã')) await press(s);
  await press(k('Enter', { code: 'Enter', keyCode: 13 }));
  const searched = await channel.waitNotice((n) => n.type === 'navigated' && /search=/.test(n.url) && n.url.includes('%C3%A7'), 15000);
  const wikiTerm = searched ? new URL(searched.url).searchParams.get('search') : null;

  channel.close();
  await api.close(token);
  const result = {
    paginaDeTeste: { obtido: values, esperado: expected, confere: JSON.stringify(values) === JSON.stringify(expected) },
    wikipedia: { termoNaUrl: wikiTerm, confere: wikiTerm === 'ação maçã' },
    teclasQueFicaramLocais: localOnly,
  };
  console.log(JSON.stringify(result, null, 2));
  console.log('salvo em', await saveResult('teclado', result));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
