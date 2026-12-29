import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AcessoController, SaudeController } from './acesso/acesso.js';
import { EquipeController } from './acesso/equipe.js';
import { Guarda } from './acesso/guarda.js';
import { identidade, identidadePortal, ROTAS_IDENTIDADE, ROTAS_PORTAL } from './acesso/identidade.js';
import { ambiente } from './comum/ambiente.js';
import { FiltroErros } from './comum/http.js';
import { registro } from './comum/registro.js';
import { AjustesController, AvisosController, IntegracoesController } from './casos/ajustes.js';
import { AnexosController } from './casos/anexos.js';
import { CasosController } from './casos/casos.js';
import { ContasController } from './contas/contas.js';
import { ContatosController } from './contas/contatos.js';
import { PortalAcessoController, PortalController } from './portal/portal.js';
import { ImportacaoController } from './importacao/importacao.js';
import { ChavesSiteController, EntradaController, LeadsController } from './funil/leads.js';
import { OportunidadesController } from './funil/oportunidades.js';
import { AjustesPerdasController, PerdasController } from './perdas/perdas.js';
import { CatalogoController } from './pedidos/catalogo.js';
import { EntregasController } from './pedidos/entregas.js';
import { PedidosController } from './pedidos/pedidos.js';
import { PropostasController } from './pedidos/propostas.js';

@Module({
  controllers: [SaudeController, AcessoController, EquipeController, ContasController, ContatosController, CatalogoController, PropostasController, PedidosController, EntregasController, ImportacaoController, CasosController, AjustesController, AvisosController, AnexosController, IntegracoesController, PortalController, PortalAcessoController, PerdasController, AjustesPerdasController, LeadsController, EntradaController, ChavesSiteController, OportunidadesController],
  providers: [{ provide: APP_GUARD, useClass: Guarda }],
})
export class AppModule {}

export async function criarApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false, logger: ['error', 'warn'] });
  app.set('trust proxy', ambiente.PROXIES_CONFIAVEIS);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: 'same-origin' } }));

  app.use((req: Request & { idRequisicao: string }, res: Response, next: NextFunction) => {
    req.idRequisicao = randomUUID();
    req.headers['x-crm-ip'] = req.ip ?? '127.0.0.1';
    res.setHeader('x-requisicao', req.idRequisicao);
    res.setHeader('cache-control', 'no-store');
    const inicio = performance.now();
    res.on('finish', () => registro.info({ requisicao: req.idRequisicao, metodo: req.method, rota: req.path, status: res.statusCode, ms: Math.round(performance.now() - inicio) }));
    // Alteração só é aceita se vier da própria aplicação (proteção contra CSRF, além do cookie SameSite).
    // A entrada de leads é chamada pelo servidor do site, sem cookie: vale a chave, e não a origem.
    if (!['GET', 'HEAD'].includes(req.method) && req.path !== '/api/entrada/leads' && req.headers.origin !== new URL(ambiente.APP_URL).origin) {
      res.status(403).json({ mensagem: 'Origem não permitida.' });
      return;
    }
    next();
  });

  for (const [base, servico, rotas] of [['/api/auth', identidade, ROTAS_IDENTIDADE], ['/api/portal/auth', identidadePortal, ROTAS_PORTAL]] as const) {
    const auth = toNodeHandler(servico);
    app.use(base, (req: Request, res: Response) => {
      if (req.method !== 'POST' || !rotas.has(req.path)) { res.status(404).json({ mensagem: 'Não encontrado.' }); return; }
      return auth(req, res);
    });
  }

  app.useBodyParser('json', { limit: '200kb' });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new FiltroErros());
  return app;
}
