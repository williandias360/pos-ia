import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ArquivoTarefasInvalidoError,
  ErroIOArquivoTarefasError,
  IdTarefaDuplicadoError,
  TarefaNaoEncontradaError,
} from '../domain/erros.js';
import type { Tarefa } from '../domain/tarefa.js';
import { ArquivoTarefasSchema } from './arquivo-tarefas.js';
import type { TarefaStore } from './tarefa-store.js';

export const CAMINHO_PADRAO_ARQUIVO_TAREFAS = fileURLToPath(
  new URL('../../data/tarefas.json', import.meta.url),
);

const TIMEOUT_LOCK_PADRAO_MS = 5000;
const INTERVALO_LOCK_PADRAO_MS = 10;
const IDADE_LOCK_OBSOLETO_PADRAO_MS = 10000;

const dormir = new Int32Array(new SharedArrayBuffer(4));

function esperar(ms: number): void {
  Atomics.wait(dormir, 0, 0, ms);
}

export interface OpcoesJsonTarefaStore {
  timeoutLockMs?: number;
  intervaloLockMs?: number;
  idadeLockObsoletoMs?: number;
}

function codigoDoErro(erro: unknown): string | undefined {
  if (typeof erro === 'object' && erro !== null && 'code' in erro) {
    const codigo = (erro as { code: unknown }).code;
    return typeof codigo === 'string' ? codigo : undefined;
  }

  return undefined;
}

function motivoDoErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

export class JsonTarefaStore implements TarefaStore {
  private readonly timeoutLockMs: number;
  private readonly intervaloLockMs: number;
  private readonly idadeLockObsoletoMs: number;

  constructor(
    private readonly caminho: string = CAMINHO_PADRAO_ARQUIVO_TAREFAS,
    opcoes: OpcoesJsonTarefaStore = {},
  ) {
    this.timeoutLockMs = opcoes.timeoutLockMs ?? TIMEOUT_LOCK_PADRAO_MS;
    this.intervaloLockMs = opcoes.intervaloLockMs ?? INTERVALO_LOCK_PADRAO_MS;
    this.idadeLockObsoletoMs =
      opcoes.idadeLockObsoletoMs ?? IDADE_LOCK_OBSOLETO_PADRAO_MS;
  }

  criar(tarefa: Tarefa): void {
    this.comLock(() => {
      const tarefas = this.ler();

      if (tarefas.some((existente) => existente.id === tarefa.id)) {
        throw new IdTarefaDuplicadoError(tarefa.id);
      }

      this.gravar([...tarefas, { ...tarefa }]);
    });
  }

  listar(): Tarefa[] {
    return this.ler();
  }

  buscarPorId(id: string): Tarefa | undefined {
    const tarefa = this.ler().find((existente) => existente.id === id);
    return tarefa ? { ...tarefa } : undefined;
  }

  salvar(tarefa: Tarefa): void {
    this.comLock(() => {
      const tarefas = this.ler();
      const indice = tarefas.findIndex((existente) => existente.id === tarefa.id);

      if (indice === -1) {
        throw new TarefaNaoEncontradaError(tarefa.id);
      }

      const atualizadas = [...tarefas];
      atualizadas[indice] = { ...tarefa };
      this.gravar(atualizadas);
    });
  }

  remover(id: string): void {
    this.comLock(() => {
      const tarefas = this.ler();
      const restantes = tarefas.filter((tarefa) => tarefa.id !== id);

      if (restantes.length === tarefas.length) {
        return;
      }

      this.gravar(restantes);
    });
  }

  private comLock<T>(operacao: () => T): T {
    this.adquirirLock();

    try {
      return operacao();
    } finally {
      this.liberarLock();
    }
  }

  private caminhoLock(): string {
    return `${this.caminho}.lock`;
  }

  private adquirirLock(): void {
    const lock = this.caminhoLock();
    const inicio = Date.now();

    try {
      mkdirSync(dirname(this.caminho), { recursive: true });
    } catch (erro) {
      throw new ErroIOArquivoTarefasError(this.caminho, motivoDoErro(erro), {
        cause: erro,
      });
    }

    for (;;) {
      try {
        const descritor = openSync(lock, 'wx');

        try {
          writeSync(descritor, String(process.pid));
        } finally {
          closeSync(descritor);
        }

        return;
      } catch (erro) {
        if (codigoDoErro(erro) !== 'EEXIST') {
          throw new ErroIOArquivoTarefasError(this.caminho, motivoDoErro(erro), {
            cause: erro,
          });
        }
      }

      if (this.lockObsoleto(lock)) {
        try {
          unlinkSync(lock);
        } catch {
          // outro processo pode ter removido o lock obsoleto primeiro
        }
        continue;
      }

      if (Date.now() - inicio >= this.timeoutLockMs) {
        throw new ErroIOArquivoTarefasError(
          this.caminho,
          `timeout ao aguardar o lock ${lock}`,
        );
      }

      esperar(this.intervaloLockMs);
    }
  }

  private liberarLock(): void {
    try {
      unlinkSync(this.caminhoLock());
    } catch {
      // best-effort: o lock pode já ter sido removido
    }
  }

  private lockObsoleto(lock: string): boolean {
    try {
      const info = statSync(lock);

      if (Date.now() - info.mtimeMs > this.idadeLockObsoletoMs) {
        return true;
      }

      const conteudo = readFileSync(lock, 'utf8').trim();
      const pid = Number.parseInt(conteudo, 10);

      if (!Number.isInteger(pid) || pid <= 0) {
        return false;
      }

      try {
        process.kill(pid, 0);
        return false;
      } catch (erro) {
        return codigoDoErro(erro) === 'ESRCH';
      }
    } catch {
      return false;
    }
  }

  private ler(): Tarefa[] {
    let conteudo: string;

    try {
      conteudo = readFileSync(this.caminho, 'utf8');
    } catch (erro) {
      if (codigoDoErro(erro) === 'ENOENT') {
        return [];
      }

      throw new ErroIOArquivoTarefasError(this.caminho, motivoDoErro(erro), {
        cause: erro,
      });
    }

    if (conteudo.trim() === '') {
      throw new ArquivoTarefasInvalidoError(this.caminho, 'arquivo vazio');
    }

    let bruto: unknown;

    try {
      bruto = JSON.parse(conteudo);
    } catch {
      throw new ArquivoTarefasInvalidoError(this.caminho, 'JSON inválido');
    }

    const resultado = ArquivoTarefasSchema.safeParse(bruto);

    if (!resultado.success) {
      throw new ArquivoTarefasInvalidoError(
        this.caminho,
        resultado.error.issues[0]?.message ?? 'formato inválido',
      );
    }

    return resultado.data.map((tarefa) => ({ ...tarefa }));
  }

  private gravar(tarefas: Tarefa[]): void {
    const validacao = ArquivoTarefasSchema.safeParse(tarefas);

    if (!validacao.success) {
      throw new ErroIOArquivoTarefasError(
        this.caminho,
        `dados inválidos: ${validacao.error.issues[0]?.message ?? 'formato inválido'}`,
      );
    }

    const conteudo = `${JSON.stringify(validacao.data, null, 2)}\n`;
    const temporario = `${this.caminho}.tmp-${process.pid}-${Date.now()}`;

    try {
      mkdirSync(dirname(this.caminho), { recursive: true });
      writeFileSync(temporario, conteudo, 'utf8');
      renameSync(temporario, this.caminho);
    } catch (erro) {
      try {
        unlinkSync(temporario);
      } catch {
        // best-effort: o temporário pode nem ter sido criado
      }

      throw new ErroIOArquivoTarefasError(this.caminho, motivoDoErro(erro), {
        cause: erro,
      });
    }
  }
}
