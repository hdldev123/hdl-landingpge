#!/usr/bin/env node
// Compara os modelos da fila escrevendo as mesmas notícias com cada um. Não publica nem grava no Redis.
// Uso: node scripts/caderno/modelos-previa.mjs --saida=<diretório>
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { agrupar, dentroDaJanela, ehOferta, jaPublicado } from './agrupar.mjs';
import { coletarFontes } from './coletar.mjs';
import { extrairCluster } from './extrair.mjs';
import { ehOpenRouter, modeloPadrao, modeloReserva, modelosExtras } from './modelos.mjs';
import { lerIndex } from './publicar.mjs';
import { redigir } from './redigir.mjs';
import { validar } from './validar.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/caderno');
const JANELA_HORAS = 30;
const QTD_ASSUNTOS = 2;

async function escrever(modelo, fontes) {
  const inicio = Date.now();
  let r;
  try {
    r = await redigir(fontes, { modelo, reserva: modelo, extras: [], esperasVolta: [20_000] });
  } catch (e) {
    r = { ok: false, motivo: e.message };
  }
  const segundos = Math.round((Date.now() - inicio) / 1000);
  if (!r.ok) return { modelo, segundos, situacao: `sem texto: ${r.motivo}` };
  if (r.dados.pular) return { modelo, segundos, situacao: `recusou o assunto: ${r.dados.motivoPular}` };
  const v = validar(r.dados, fontes.map((f) => f.texto));
  return { modelo, segundos, situacao: v.ok ? `aprovado (${v.post.palavras} palavras)` : `reprovado: ${v.erros.join('; ')}`, dados: r.dados };
}

function emMarkdown({ modelo, segundos, situacao, dados }) {
  const linhas = [`## ${modelo}`, '', `${situacao}, em ${segundos} s`, ''];
  if (Array.isArray(dados?.secoes)) {
    linhas.push(`### ${dados.titulo}`, '', `*${dados.subtitulo}*`, '');
    for (const s of dados.secoes) linhas.push(...(s?.titulo ? [`**${s.titulo}**`, ''] : []), ...[s?.paragrafos ?? []].flat().flatMap((p) => [p, '']));
    linhas.push(`**Por que importa:** ${dados.porQueImporta}`, '');
  }
  return linhas.join('\n');
}

async function main() {
  const saida = process.argv.find((a) => a.startsWith('--saida='))?.slice(8) || 'modelos-previa';
  await mkdir(saida, { recursive: true });
  const modelos = [...new Set([modeloPadrao(), modeloReserva(), ...modelosExtras()])];
  const semChave = modelos.filter((m) => ehOpenRouter(m) && !process.env.OPENROUTER_API_KEY);
  if (semChave.length) console.log(`Sem OPENROUTER_API_KEY; fora da prévia: ${semChave.join(', ')}.`);

  const { posts } = await lerIndex(RAIZ);
  const recentes = dentroDaJanela(await coletarFontes(), JANELA_HORAS).filter((it) => !ehOferta(it.titulo));
  const assuntos = agrupar(recentes).filter((c) => !jaPublicado(c, posts));
  let feitos = 0;
  for (const assunto of assuntos) {
    if (feitos >= QTD_ASSUNTOS) break;
    const fontes = await extrairCluster(assunto, { max: 3 });
    if (!fontes.length) continue;
    feitos++;
    console.log(`\nAssunto ${feitos}: ${assunto.titulo}`);
    const textos = await Promise.all(modelos.filter((m) => !semChave.includes(m)).map((m) => escrever(m, fontes)));
    for (const t of textos) console.log(`RESULTADO ${t.modelo} | ${t.segundos} s | ${t.situacao}`);
    const partes = [`# ${assunto.titulo}`, ...textos.map(emMarkdown), '# Fontes', ...fontes.map((f) => `## ${f.item.fonteNome}\n\n${f.item.url}\n\n${f.texto}`)];
    await writeFile(path.join(saida, `assunto-${feitos}.md`), partes.join('\n\n'));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error('Falha na prévia dos modelos:', e);
    process.exitCode = 1;
  });
}
