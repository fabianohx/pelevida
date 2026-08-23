/**
 * Data de calendário para coluna `date`.
 *
 * O driver do `pg` serializa um `Date` como timestamp no **fuso local do
 * processo**. Um `Date` construído em UTC — `2026-10-22T00:00:00Z` — vira
 * `2026-10-21 21:00-03` num processo em São Paulo, e o Postgres, ao converter
 * para `date`, guarda **21 de outubro**. Um dia a menos, em silêncio.
 *
 * Onde isso aparece: validade de lote, validade de pacote, início e fim de
 * mensalidade. Todas colunas `date`, todas com um dia de erro que só é notado
 * quando um lote "vence amanhã" e já venceu.
 *
 * A correção é não deixar o driver decidir: vai como texto `YYYY-MM-DD`, lido
 * dos componentes UTC.
 */
export function dataCivil(d: Date | null): string | null {
	if (d === null) return null;
	const ano = d.getUTCFullYear();
	const mes = String(d.getUTCMonth() + 1).padStart(2, "0");
	const dia = String(d.getUTCDate()).padStart(2, "0");
	return `${ano}-${mes}-${dia}`;
}

/**
 * O caminho de volta: coluna `date` para `Date`.
 *
 * O driver devolve `date` ora como `Date` na meia-noite **local**, ora como
 * texto, dependendo de configuração. Interpolar o valor num template
 * (`${v}T12:00:00Z`) funciona no caso texto e produz `Invalid Date` no caso
 * objeto — um `NaN` que só aparece três telas adiante.
 *
 * O resultado é sempre meio-dia UTC. Meio-dia, e não meia-noite, porque
 * meia-noite mais qualquer fuso positivo vira o dia anterior — o mesmo erro de
 * um dia que `dataCivil` evita na escrita.
 */
export function deDataCivil(valor: Date | string | null): Date | null {
	if (valor === null) return null;
	const iso = valor instanceof Date ? dataCivil(valor) : String(valor).slice(0, 10);
	return iso === null ? null : new Date(`${iso}T12:00:00Z`);
}
