# Redesign de UI: etiqueta de gôndola

Regra do trabalho: não quebrar o que funciona. Modelo de dados, repositórios, APIs,
parser de voz e regras do Firestore ficam como estão. Os testes existentes não mudam.

## Crítica do produto antes do redesign

Gravidade: **alta** = gera dado errado ou perda; **média** = atrasa ou confunde; **baixa** = ruído.

| # | Problema | Onde | Gravidade |
|---|---|---|---|
| 1 | Finalizar leva um toque, sem aviso de itens sem preço. O total fecha menor que o real e o "último preço" do produto vira R$ 0,00 | compra | alta |
| 2 | Excluir pelo editor não tem desfazer; excluir por swipe tem | compra | alta |
| 3 | "Copiado!" aparece mesmo quando a cópia falha | família | alta |
| 4 | Erros de voz e de gravação aparecem no topo da lista, fora da tela de quem rolou e longe do botão que falhou | compra | média |
| 5 | Excluir compra em andamento só existe por swipe | início | média |
| 6 | O app guarda o último preço de cada produto, mas não mostra na hora de decidir | compra | média |
| 7 | Com compra em andamento, o formulário de nova compra ainda vem primeiro; compra de dia anterior aparece duas vezes | início | média |
| 8 | Branco sobre o verde principal tem contraste 3,65:1 (mínimo 4,5:1); no botão Finalizar, 2,47:1 | geral | média |
| 9 | Tocar num item do ranking muda um gráfico que está fora da tela | gastos | média |
| 10 | Eixo de preço arredonda para reais inteiros e repete rótulos em produtos baratos | gastos | média |
| 11 | Modais não prendem o foco, não o devolvem e deixam a página rolar atrás | geral | média |
| 12 | Conta na nuvem recebe convite para carregar dados de exemplo que só existem no modo local | início | baixa |
| 13 | Ícone de microfone em toda linha, selos e ícones em caixinhas competem com o preço | geral | baixa |
| 14 | "Configure o Firebase depois" é texto de desenvolvedor | entrada | baixa |

Visualmente, o app era uma pilha de cards iguais: mesmo raio, mesma sombra, ícone em
caixinha verde-clara e pílula colorida. Nada indicava o que importa primeiro.

## Direção

A etiqueta de gôndola resolve o mesmo problema que este app: mostrar preço de relance.

- **O preço é o maior elemento.** Centavos menores; preço por kg/L/un sempre logo abaixo.
- **Linhas no lugar de cards.** Caixa só quando algo pede ação.
- **Cada cor tem uma função.** Verde: ação. Amarelo: falta preço ou requer atenção.
  Vermelho: excluir, gravando, erro ou preço que subiu.
- **Sem cenografia.** Nada de código de barras, papel rasgado ou splash de oferta.
- A conferência da nota usa a lógica de colunas do cupom: anotado e cobrado lado a lado.

Tipografia: Archivo condensada para preços e títulos; fonte do sistema no resto.

## Decisões

- Aviso ao finalizar **só** quando há item sem preço. Confirmar sempre vira toque automático.
- Swipe continua, agora como atalho de uma ação visível.
- "Última compra" compara pelo produto normalizado e pode misturar marcas. Por isso o texto
  informa o fato ("12% acima da última compra") e não recomenda nada.
- A animação de abertura foi mantida, com cores do novo sistema.
- O aviso de item sem preço também vale para "Finalizar" na tela inicial.
- Removidos: os atalhos dos 5 produtos mais comprados no gráfico de preços (o seletor lista os
  mesmos produtos) e a contagem de produtos em Gastos.

## Base da pesquisa

- Alvos de toque: [WCAG 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html), [NN/g](https://www.nngroup.com/articles/touch-target-size/)
- Ações só por swipe: [NN/g](https://www.nngroup.com/articles/contextual-swipe/)
- Confirmar e desfazer: [NN/g](https://www.nngroup.com/articles/confirmation-dialog/)
- Entrada numérica: [GOV.UK](https://design-system.service.gov.uk/components/text-input/), [Baymard](https://baymard.com/blog/mobile-touch-keyboards)
- Estado offline: [web.dev](https://web.dev/articles/offline-ux-design-guidelines)
- Preço por unidade de medida e etiqueta: [Procon-SP](https://www.procon.sp.gov.br/wp-content/uploads/2026/06/Cartilha-Orientativa-Supermercados.pdf)
- Padrões associados a layout de IA: [Krebs](https://adriankrebs.ch/blog/design-slop/) (amostra de landing pages, evidência fraca)

Não foi encontrado estudo sobre uso com uma mão empurrando carrinho, nem sobre digitação
de valores em reais. Esses pontos pedem teste com pessoas no mercado.
