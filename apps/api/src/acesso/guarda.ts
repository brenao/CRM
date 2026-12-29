import { type CanActivate, createParamDecorator, type ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException, Inject } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { type Perfil, poolApp, type Usuario } from '../banco/banco.js';
import { identidade, identidadePortal } from './identidade.js';

export const EXIGEM_SEGUNDO_FATOR: Perfil[] = ['gerente', 'diretora', 'administrador'];
export type Cliente = { id: string; nome: string; email: string; sessao: string; ip: string; requisicao: string };
type Req = Request & { usuario?: Usuario; cliente?: Cliente; idRequisicao: string };

/** Rota sem login. Use só em convite e verificação de saúde. */
export const Publica = () => SetMetadata('publica', true);
/** Perfis aceitos. Rota sem esta marca, sem @Publica e sem @QualquerPerfil é recusada: o esquecimento fecha, não abre. */
export const Perfis = (...p: Perfil[]) => SetMetadata('perfis', p);
export const QualquerPerfil = () => SetMetadata('perfis', 'todos');
/** Rota do portal: só aceita a sessão do cliente, nunca a da equipe. */
export const DoPortal = () => SetMetadata('portal', true);
/** Permite uso antes de cadastrar o segundo fator. */
export const SemSegundoFator = () => SetMetadata('semSegundoFator', true);
export const Eu = createParamDecorator((_: unknown, c: ExecutionContext) => c.switchToHttp().getRequest<Req>().usuario);

export const EuCliente = createParamDecorator((_: unknown, c: ExecutionContext) => c.switchToHttp().getRequest<Req>().cliente);

@Injectable()
export class Guarda implements CanActivate {
  constructor(@Inject(Reflector) private r: Reflector) {}
  async canActivate(c: ExecutionContext) {
    const alvo = [c.getHandler(), c.getClass()];
    if (this.r.getAllAndOverride('publica', alvo)) return true;
    if (this.r.getAllAndOverride('portal', alvo)) {
      const req = c.switchToHttp().getRequest<Req>(), s = await identidadePortal.api.getSession({ headers: fromNodeHeaders(req.headers) });
      const k = s && (await poolApp.query('select * from crm.cliente_da_sessao($1)', [s.user.id])).rows[0];
      if (!k) throw new UnauthorizedException();
      req.cliente = { ...k, sessao: s.session.id, ip: req.ip ?? '', requisicao: req.idRequisicao };
      return true;
    }
    const perfis = this.r.getAllAndOverride<Perfil[] | 'todos'>('perfis', alvo);
    const req = c.switchToHttp().getRequest<Req>();
    const s = await identidade.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!s) throw new UnauthorizedException();
    const { rows } = await poolApp.query('select * from crm.usuario_da_sessao($1)', [s.user.id]);
    if (!rows[0]) throw new UnauthorizedException();
    const u: Usuario = { ...rows[0], segundoFator: !!(s.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled, sessao: s.session.id, ip: req.ip ?? '', requisicao: req.idRequisicao };
    req.usuario = u;
    if (EXIGEM_SEGUNDO_FATOR.includes(u.perfil) && !u.segundoFator && !this.r.getAllAndOverride('semSegundoFator', alvo)) {
      throw new ForbiddenException({ codigo: 'SEGUNDO_FATOR', mensagem: 'Cadastre o segundo fator para continuar.' });
    }
    if (!perfis || (perfis !== 'todos' && !perfis.includes(u.perfil))) throw new ForbiddenException();
    return true;
  }
}
