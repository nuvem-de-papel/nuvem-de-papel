import "server-only";

// Cotação de frete em tempo real pela Frenet (23/12/2026). Server-side
// apenas: o token (FRENET_TOKEN) nunca sai do servidor e nunca é impresso.
// API: POST {base}/shipping/quote com header "token" (docs.frenet.com.br).
// Qualquer falha (sem token, HTTP != 200, JSON ruim, mais de 5 s, nenhum
// serviço sem erro) devolve null: quem chama usa a tabela freight_tabelas
// como reserva. FRENET_API_URL troca a base (E2E aponta para um mock local).

// Caixa padrão quando o produto não tem embalagem própria cadastrada.
// Joaquim (23/12/2026): 20 x 11 x 5 cm e 300 g até medir a caixa real.
// Mudar só aqui.
export const CAIXA_PADRAO = {
  comprimentoCm: 20,
  larguraCm: 11,
  alturaCm: 5,
  pesoKg: 0.3,
} as const;

export const FRENET_TIMEOUT_MS = 5000;

export type VolumeFrete = {
  sku: string;
  pesoKg: number;
  comprimentoCm: number;
  alturaCm: number;
  larguraCm: number;
  qty: number;
};

export type ServicoFrenet = {
  codigo: string;
  transportadora: string;
  servico: string;
  valor: number;
  prazo: number;
};

type RespostaFrenet = {
  ShippingSevicesArray?: unknown;
  ShippingServicesArray?: unknown;
};

type ServicoBruto = {
  Carrier?: unknown;
  ServiceCode?: unknown;
  ServiceDescription?: unknown;
  ShippingPrice?: unknown;
  DeliveryTime?: unknown;
  Error?: unknown;
};

export function frenetConfigurada(): boolean {
  return (process.env.FRENET_TOKEN ?? "").trim().length > 10;
}

function baseFrenet(): string {
  return (process.env.FRENET_API_URL || "https://api.frenet.com.br").replace(/\/$/, "");
}

// código do serviço vira parte do id da opção (frenet-<codigo>): só letras,
// números e _ — o mesmo filtro valida o id que volta do navegador.
function codigoSeguro(v: unknown): string | null {
  const c = String(v ?? "").trim();
  return /^[A-Za-z0-9_]{1,30}$/.test(c) ? c : null;
}

function texto(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

export async function cotarFrenet(input: {
  cepOrigem: string;
  cepDestino: string;
  valorDeclarado: number;
  volumes: VolumeFrete[];
}): Promise<ServicoFrenet[] | null> {
  if (!frenetConfigurada()) return null;
  if (input.volumes.length === 0) return null;

  const corpo = {
    SellerCEP: input.cepOrigem,
    RecipientCEP: input.cepDestino,
    ShipmentInvoiceValue: Math.round(Math.max(0, input.valorDeclarado) * 100) / 100,
    RecipientCountry: "BR",
    ShippingItemArray: input.volumes.map((v) => ({
      Weight: v.pesoKg,
      Length: v.comprimentoCm,
      Height: v.alturaCm,
      Width: v.larguraCm,
      Quantity: v.qty,
      SKU: v.sku,
    })),
  };

  let json: RespostaFrenet;
  try {
    const r = await fetch(`${baseFrenet()}/shipping/quote`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        token: (process.env.FRENET_TOKEN ?? "").trim(),
      },
      body: JSON.stringify(corpo),
      cache: "no-store",
      signal: AbortSignal.timeout(FRENET_TIMEOUT_MS),
    });
    if (!r.ok) {
      console.warn(`[frenet] cotacao HTTP ${r.status}; usando tabela de reserva`);
      return null;
    }
    json = (await r.json()) as RespostaFrenet;
  } catch (e) {
    const motivo = e instanceof Error && e.name === "TimeoutError" ? "timeout 5s" : "falha de rede";
    console.warn(`[frenet] cotacao ${motivo}; usando tabela de reserva`);
    return null;
  }

  // a documentação escreve "ShippingSevicesArray" (sem o r); aceita as duas
  const lista = json?.ShippingSevicesArray ?? json?.ShippingServicesArray;
  if (!Array.isArray(lista)) return null;

  const servicos: ServicoFrenet[] = [];
  const vistos = new Set<string>();
  for (const bruto of lista as ServicoBruto[]) {
    if (!bruto || bruto.Error === true || String(bruto.Error).toLowerCase() === "true") continue;
    const codigo = codigoSeguro(bruto.ServiceCode);
    const valor = Number(String(bruto.ShippingPrice ?? "").replace(",", "."));
    const prazo = Math.floor(Number(bruto.DeliveryTime));
    if (!codigo || vistos.has(codigo)) continue;
    if (!Number.isFinite(valor) || valor <= 0 || valor > 10000) continue;
    vistos.add(codigo);
    servicos.push({
      codigo,
      transportadora: texto(bruto.Carrier, 40) || "Transportadora",
      servico: texto(bruto.ServiceDescription, 60) || codigo,
      valor: Math.round(valor * 100) / 100,
      prazo: Number.isFinite(prazo) && prazo > 0 ? prazo : 0,
    });
  }
  servicos.sort((a, b) => a.valor - b.valor);
  return servicos.length > 0 ? servicos : null;
}
