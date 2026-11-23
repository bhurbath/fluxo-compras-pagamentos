import { Prisma } from "@prisma/client";

/**
 * Translates a raw Prisma error into a message safe to show a user. Without
 * this, unique/foreign-key constraint violations reach Server Actions as
 * raw PrismaClientKnownRequestErrors, which either crash with an opaque
 * stack trace (dev) or get fully redacted by Next.js (production) — neither
 * tells the user what actually went wrong.
 */
export function toFriendlyError(error: unknown): Error {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P2002":
        return new Error("Já existe um registro com esse valor único (ex: nome duplicado).");
      case "P2003":
        return new Error(
          "Um dos itens selecionados não existe mais. Atualize a página e tente de novo."
        );
      case "P2025":
        return new Error(
          "Registro não encontrado. Ele pode ter sido removido — atualize a página."
        );
      case "P2020":
        return new Error("Um dos valores informados é grande ou pequeno demais.");
    }
  }
  // Qualquer outro erro do Prisma (código não mapeado acima, erro de
  // validação da consulta, falha de conexão…) traz uma mensagem técnica de
  // vários KB, com a consulta inteira. Ela não diz nada útil a quem usa o
  // sistema e, colocada na URL por redirectComErro, estourava o limite de
  // tamanho do cabeçalho — a pessoa via só "Ocorreu um erro inesperado.".
  // Registra o erro real no log do servidor (Vercel > Logs) e mostra uma
  // mensagem curta.
  if (
    error instanceof Prisma.PrismaClientKnownRequestError ||
    error instanceof Prisma.PrismaClientValidationError ||
    error instanceof Prisma.PrismaClientUnknownRequestError ||
    error instanceof Prisma.PrismaClientInitializationError ||
    error instanceof Prisma.PrismaClientRustPanicError
  ) {
    console.error("[toFriendlyError] erro do banco não mapeado:", error);
    return new Error(
      "Não foi possível salvar por um erro no banco de dados. Confira os campos e tente de novo; " +
        "se continuar, avise o Financeiro."
    );
  }
  if (error instanceof Error) {
    // Erros nossos (validação/regra de negócio) já são curtos; os demais
    // ficam registrados para diagnóstico.
    console.error("[toFriendlyError]", error);
    return error;
  }
  console.error("[toFriendlyError] valor lançado não é um Error:", error);
  return new Error("Erro inesperado.");
}
