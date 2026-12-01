import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ManualAjuda } from "@/app/ajuda/_components/manual-ajuda";
import { STATUS_LEGIVEL } from "@/app/solicitacoes/_components/status-legivel";

// O manual é texto escrito à mão; estes testes só pegam o tipo de
// desatualização mais fácil de esquecer: um status novo sem explicação ou um
// link do índice apontando para uma seção que não existe.
describe("ManualAjuda", () => {
  const html = renderToStaticMarkup(createElement(ManualAjuda));

  it("explica todos os status que o sistema mostra", () => {
    for (const rotulo of Object.values(STATUS_LEGIVEL)) {
      expect(html).toContain(`<td>${rotulo}</td>`);
    }
  });

  it("cada link do índice aponta para uma seção que existe", () => {
    const ancoras = Array.from(html.matchAll(/href="#([^"]+)"/g), (m) => m[1]);
    expect(ancoras.length).toBeGreaterThan(5);
    for (const id of ancoras) {
      expect(html).toContain(`id="${id}"`);
    }
  });
});
