# Design: Excluir Compra em Andamento na Home

**Data:** 2027-01-01  
**Escopo:** Pequena mudança

## Intenção e Motivação
Permitir excluir compras com status `active` ("Em andamento") para remover listas abandonadas e evitar acúmulo de lixo na tela inicial.

## Objetivos e Não-Objetivos
- **Objetivo:** Permitir excluir qualquer compra em andamento diretamente pela tela inicial (`/`), removendo a compra e todos os seus itens do armazenamento local e do Firestore.
- **Não-objetivo:** Excluir compras já finalizadas (`completed`), que alimentam o histórico de preços e o dashboard.
- **Não-objetivo:** Adicionar ação de exclusão na tela interna da compra (`/trips/[tripId]`).
- **Anti-objetivo:** Excluir acidentalmente uma compra inteira sem confirmação do usuário.

## Restrições
- `firestore.rules` já autoriza `allow delete: if isHouseholdMember(householdId)` em `trips/{tripId}` e `trips/{tripId}/items/{itemId}` — nenhuma alteração de regras necessária.
- No Firestore, deletar o documento `trip` não remove automaticamente a subcoleção `items`; o repositório deve remover os documentos de `items` (em batches respeitando o limite de 500 operações do Firestore) e o documento da `trip`.
- `deleteTrip` deve rejeitar compras já finalizadas (`status !== "active"`) como guarda defensiva, preservando a integridade de `products` e `priceHistory`.
- Deve funcionar tanto online quanto offline (`commitOfflineSafe` no Firestore e persistência no `localRepository`).

## Abordagens Consideradas
1. **Home (swipe para a esquerda) + botão dentro da compra:** oferece dois pontos de entrada, mas adiciona controles na tela da compra ativa.
2. **Apenas na Home (escolhida):** mantém a tela da compra focada em adicionar/editar itens e concentra a limpeza de compras abandonadas na lista "Em andamento" da Home.
3. **Apenas dentro da compra:** exigiria abrir cada compra abandonada individualmente para apagá-la.

## Design da Solução
- **Repositório (`GroceryRepository`, `localRepository`, `firestoreRepository`):**
  - Adicionar `deleteTrip(householdId: string, tripId: string): Promise<void>`.
  - Validar que a compra existe e está com `status === "active"` (caso contrário, lançar erro claro).
  - No `localRepository`: remover a compra da lista de trips do household, remover seus itens em `itemsByTrip[tripId]` e notificar os listeners de trips/itens.
  - No `firestoreRepository`: ler os documentos de `items`, apagar em chunks de até 450 writes por `writeBatch`, incluindo o delete da `trip` no último batch, usando `commitOfflineSafe`.
- **UI na Home (`src/app/page.tsx`):**
  - Envolver cada card de compra em andamento com `SwipeableItemRow` (reaproveitando o gesto de swipe para a esquerda → botão vermelho "Excluir" já usado nos itens; toque normal navega para `/trips/${trip.id}`).
  - Ao tocar em **Excluir**, abrir um diálogo/modal simples de confirmação ("Excluir compra em andamento?", mostrando o nome do supermercado e a contagem de itens, com botões **Cancelar** e **Excluir compra**, fechável com `Escape`).
  - Ao confirmar, chamar `repository.deleteTrip(household.id, trip.id)`, exibindo estado de carregamento e mensagem de erro caso falhe.

## Decisões deixadas para implementação
- Manter o card com borda arredondada (`rounded-2xl overflow-hidden border border-emerald-200`) envolvendo o `SwipeableItemRow` para preservar o visual atual dos cards de "Em andamento".
- Atualizar mocks de `GroceryRepository` nos testes existentes (`HomeAndHousehold.test.tsx`, `DashboardView.test.tsx`, etc.) e adicionar testes unitários (`localRepository.test.ts`) e de fluxo (`HomeAndHousehold.test.tsx`).
