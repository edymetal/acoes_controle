# Plano do projeto — Controle de Ações Americanas

> A [seção 11](#11-plano-da-estratégia-de-compra-com-cinco-entradas) registra as cinco entradas de compra e suas correções. A [seção 12](#12-estratégia-de-venda-com-três-saídas) reúne a regra atual de venda e sua implementação. As seções anteriores preservam o planejamento original do projeto.

## 1. Objetivo

Criar um site moderno, profissional, responsivo e gratuito no GitHub Pages para acompanhar uma carteira de ações americanas. A fonte será a planilha Google Sheets informada, mantida privada e acessada em modo de leitura por uma conta de serviço.

O sistema apresentará posição atual, histórico de compras e vendas, capital investido, lucro realizado, resultado em aberto e sinais baseados no preço médio, mínima e máxima dos últimos 12 meses.

> Atualização de 27/07/2026: o GitHub Pages publica somente o aplicativo. Os dados financeiros não fazem parte do artefato e só são lidos da planilha privada após autenticação Firebase e autorização Google de somente leitura. Os datasets de versões antigas ainda precisam ser removidos do histórico Git por uma operação coordenada.

## 2. Escopo funcional

### Dashboard

- Patrimônio atual da carteira em USD.
- Custo atual das posições abertas.
- Total histórico de compras.
- Lucro ou prejuízo realizado.
- Lucro ou prejuízo não realizado (em aberto).
- Resultado total e rentabilidade da carteira.
- Quantidade de ativos e posições abertas.
- Distribuição da carteira por ativo.
- Maiores altas e quedas em aberto.
- Resumo dos sinais da estratégia anual.
- Data e hora da última sincronização.

### Carteira atual

- Ticker, quantidade, preço médio, cotação atual, custo, valor de mercado e participação.
- Lucro/prejuízo em aberto em USD e percentual.
- Mínima, média e máxima de 12 meses.
- Ordenação, busca e filtros.

### Histórico de movimentações

- Consulta unificada de compras e vendas.
- Filtros por ticker, tipo e período.
- Data, quantidade, preço unitário e valor total.
- Paginação e estado vazio quando não houver registros.

### Estratégia de 12 meses

- **Abaixo da média:** sinal de compra quando a cotação estiver abaixo da média anual.
- **Intensidade de compra:** aumenta conforme o preço se aproxima da mínima anual, usando a posição normalizada entre média e mínima.
- **Próxima da máxima:** alerta quando o preço estiver até 5% abaixo da máxima anual.
- **Rompimento:** sinal destacado quando a cotação superar a máxima anual, aumentando de intensidade conforme a distância acima da máxima.
- Legenda clara de cores e aviso de que os sinais são indicadores matemáticos, não recomendação de investimento.

## 3. Origem dos dados

- Planilha: `1cdPXA3O0DoSfOILOpc7GZjWHI7tHnhgRH9aMXdU-_F0`.
- Compras: aba `Ações Hist`, intervalo `F25:J1000`.
- Vendas: aba `Ações Hist`, intervalo `AJ25:AM1000`.
- Cotações e dados anuais: aba `Ações Base`, intervalo `H12:Q1000`.
- Os cabeçalhos imediatamente anteriores aos intervalos serão usados para validar o mapeamento real das colunas.
- Linhas vazias, fórmulas sem resultado e valores inválidos serão descartados ou sinalizados no relatório de sincronização.

## 4. Arquitetura

1. A planilha permanece privada e é compartilhada somente com as contas Google autorizadas.
2. O usuário entra pelo Firebase e autoriza temporariamente o escopo `spreadsheets.readonly`.
3. O navegador lê os intervalos pela API do Google Sheets e normaliza os dados apenas em memória.
4. O token OAuth temporário é mantido no `sessionStorage` da aba até expirar, permitindo recarregar a página sem nova autorização. Os dados financeiros não são persistidos nem adicionados ao cache do PWA.
5. O script Node.js com conta de serviço continua opcional para diagnóstico local e grava somente em `private-data/`, ignorado pelo Git.
6. O workflow executa testes, auditoria, build e verificação de privacidade antes de publicar somente o aplicativo no GitHub Pages.

## 5. Modelo financeiro e regras de cálculo

As movimentações serão ordenadas cronologicamente e processadas por ticker com custo médio móvel:

- **Compra:** aumenta quantidade e custo acumulado; o preço médio passa a ser `novo custo / nova quantidade`.
- **Venda:** reduz a quantidade pelo custo médio vigente e registra lucro realizado como `quantidade vendida × (preço de venda − preço médio vigente)`.
- **Custo da posição aberta:** `quantidade atual × preço médio`.
- **Valor de mercado:** `quantidade atual × cotação atual`.
- **Resultado em aberto:** `valor de mercado − custo da posição aberta`.
- **Rentabilidade aberta:** `resultado em aberto / custo da posição aberta`.
- **Resultado total:** `lucro realizado + resultado em aberto`.

Serão exibidos separadamente o total histórico comprado e o custo das posições ainda abertas, evitando ambiguidade no termo “total investido”. Vendas acima da posição disponível, valores ausentes ou datas inválidas serão reportados como avisos de integridade.

No patrimônio consolidado, a renda variável usa valor de mercado. A renda fixa usa temporariamente o principal aplicado como aproximação identificada, pois a origem não fornece saldo atual ou marcação a mercado; valores líquidos e lucros no vencimento ficam em uma projeção separada. A data é suficiente para processar operações do mesmo ativo no mesmo dia: horário ou sequência da fonte refinam a ordem quando disponíveis e, na ausência deles, compras são processadas antes das vendas.

## 6. Regra dos sinais anuais

Para preço atual `P`, média `M`, mínima `L` e máxima `H`:

- Se `P < M`, intensidade de compra = `clamp((M − P) / (M − L), 0, 1)`.
- Se `P <= L`, o sinal de compra recebe intensidade máxima.
- Se `H × 0,95 <= P <= H`, o ativo recebe alerta de proximidade da máxima.
- Se `P > H`, o ativo recebe sinal de rompimento; a intensidade cresce com `(P − H) / H`, limitada visualmente para não distorcer o painel.
- Dados anuais ausentes ou incoerentes não geram sinal e aparecem como “dados insuficientes”.

## 7. Experiência e identidade visual

- Aplicação React + TypeScript, construída com Vite.
- Visual financeiro contemporâneo, com fundo escuro, superfícies em camadas, alto contraste e cores semânticas.
- Menu responsivo para Dashboard, Carteira, Movimentações e Estratégia.
- Gráficos acessíveis, tabelas responsivas, indicadores com ícones e tooltips.
- Formatação brasileira para datas e formatação em USD para valores.
- Estados completos de carregamento, erro, ausência de dados e dados desatualizados.
- Acessibilidade por teclado, foco visível, rótulos e contraste adequado.

## 8. Etapas de execução

### Etapa 1 — Auditoria e segurança

- Validar acesso da conta de serviço e estrutura real dos intervalos.
- Confirmar cabeçalhos, tipos, datas, moedas e fórmulas retornadas.
- Proteger `auth/` no `.gitignore` e verificar que a chave nunca entrou no histórico Git.

### Etapa 2 — Coletor e contrato de dados

- Implementar autenticação OAuth da conta de serviço.
- Ler os três intervalos via Google Sheets API v4.
- Normalizar datas e números do locale da planilha.
- Gerar contrato JSON versionado, métricas de integridade e timestamp.
- Criar dados de demonstração seguros para desenvolvimento sem credencial.

### Etapa 3 — Motor de carteira

- Consolidar compras e vendas cronologicamente.
- Calcular posição, custo médio, lucro realizado e resultado em aberto.
- Implementar sinais da faixa anual.
- Cobrir regras e casos extremos com testes automatizados.

### Etapa 4 — Interface

- Construir layout, navegação e componentes reutilizáveis.
- Implementar Dashboard e gráficos.
- Implementar Carteira, Histórico e Estratégia.
- Adicionar busca, filtros, ordenação e responsividade.

### Etapa 5 — Qualidade

- Testes unitários dos cálculos e do parser.
- Verificação de build, lint e tipos.
- Teste visual em desktop e celular.
- Auditoria de acessibilidade, conteúdo, desempenho e ausência de segredos.

### Etapa 6 — Publicação e operação

- Criar workflow do GitHub Actions para sincronização e deploy.
- Documentar configuração do secret e ativação do GitHub Pages.
- Publicar na branch configurada e validar a URL final.
- Documentar atualização manual e diagnóstico de falhas.

## 9. Critérios de aceite

- Nenhuma credencial presente no código, build, logs ou histórico Git.
- Dados reais dos três intervalos carregados e mapeados corretamente.
- Totais financeiros conciliados com as movimentações.
- Posição atual e sinais anuais exibidos para todos os tickers válidos.
- Filtros, tabelas e navegação funcionais em desktop e celular.
- Build reproduzível e testes aprovados.
- GitHub Actions apto a sincronizar e publicar no GitHub Pages gratuitamente.
- README com configuração, segurança, regras de cálculo e operação.

## 10. Entregáveis

- Código-fonte completo do site.
- Script seguro de sincronização da planilha.
- Arquivo JSON sanitizado usado pela interface.
- Testes automatizados.
- Workflows de atualização e publicação.
- Documentação técnica e operacional.

## 11. Plano da estratégia de compra com cinco entradas

### 11.1. Objetivo e escopo desta entrega

Plano elaborado antes da implementação para cinco compras de valores iguais durante a queda, começando em 30% do intervalo anual e incluindo uma entrada em 5%. O usuário autorizou posteriormente sua implementação. As subseções seguintes registram os critérios acordados; o resultado da execução consta em 11.11.

O percentual é a posição da cotação entre a mínima e a máxima dos últimos 365 dias, e não uma queda percentual em relação à média anual ou ao preço médio da carteira:

`r = (cotação − mínima anual) / (máxima anual − mínima anual) × 100`.

### 11.2. Regra acordada

O orçamento adicional é a diferença entre o teto e o piso configurados, dividido em cinco parcelas. Com piso de US$ 65 e teto de US$ 115, cada parcela é de US$ 10 e os alvos de custo são US$ 75, US$ 85, US$ 95, US$ 105 e US$ 115.

| Faixa atual da cotação | Alvo de custo padrão | Exemplo de preço com mínima de US$ 100 e máxima de US$ 200 |
|---|---:|---|
| Acima de 30%, antes da zona de venda | Sem compra | Acima de US$ 130 |
| Acima de 20% até 30%, inclusive | US$ 75 | Acima de US$ 120 até US$ 130 |
| Acima de 10% até 20%, inclusive | US$ 85 | Acima de US$ 110 até US$ 120 |
| Acima de 5% até 10%, inclusive | US$ 95 | Acima de US$ 105 até US$ 110 |
| De 0% até 5%, inclusive | US$ 105 | De US$ 100 até US$ 105 |
| Abaixo de 0% | US$ 115 | Abaixo de US$ 100 |

Os limites são intencionais: exatamente 30%, 20%, 10% e 5% já pertencem ao respectivo novo degrau. Exatamente na mínima anual, permanece o quarto alvo; o quinto depende de cotação estritamente abaixo da mínima.

As zonas de venda continuam sendo avaliadas com a prioridade atual. Uma faixa anual muito estreita pode sobrepor uma região de compra ao gatilho de venda; esse caso deve preservar a precedência existente, com teste de regressão.

### 11.3. Comportamento dos aportes

- Calcular cada parcela a partir de `(teto − piso) / 5`, respeitando as configurações gerais e o peso de cada ação. A igualdade deve continuar válida quando piso ou teto forem alterados.
- Calcular a compra sugerida como o que falta entre o alvo da faixa e o custo da posição em aberto, limitada ao espaço restante até o teto. O valor de mercado não substitui esse custo.
- Se o custo inicial já estiver acima de um alvo, não sugerir compra naquele nível. Exemplo: custo de US$ 100, alvo de US$ 95: aguardar; alvo de US$ 105: sugerir apenas US$ 5.
- Se a cotação pular degraus, completar diretamente o alvo da faixa atual. Exemplo: custo de US$ 65 e cotação em 5%: sugerir US$ 40, não apenas uma parcela de US$ 10.
- Depois de uma compra registrada, recalcular com o novo custo. Permanecer na mesma faixa ou recuperar para uma faixa superior não libera outra compra quando o custo já atingiu o alvo.
- Ao alcançar o teto de custo, encerrar os aportes, mesmo que o preço continue caindo. Manter a baixa do custo nas vendas conforme a contabilidade atual.
- A aplicação continua sendo um painel de sinais: não envia ordens à corretora nem controla o saldo disponível para investir.

Os alvos devem ser calculados em centavos a partir de frações acumuladas do orçamento. O quinto alvo precisa coincidir exatamente com o teto; quando o orçamento não for divisível por cinco centavos, admitir diferença de até um centavo entre parcelas, sem exceder o teto.

Se o custo remanescente de vendas contiver frações de centavo, a compra executável deve respeitar o espaço real disponível: arredondar o aporte para baixo quando necessário e não emitir operação inferior a um centavo. Testar separadamente resíduos contábeis e imprecisões de ponto flutuante, sem sugerir um aporte que ultrapasse o alvo ou o teto.

### 11.4. Diagnóstico do código e das telas

| Área | Situação encontrada | Mudança planejada |
|---|---|---|
| `src/types.ts` | Três gatilhos configuráveis e três parcelas monetárias independentes | Representar quatro limites positivos e o quinto nível abaixo da mínima, com identificação da versão da estratégia |
| `src/lib/settings.ts` | Padrões 35/20/10 e parcelas 10/25/15; alvos limitados ao teto | Padrões 30/20/10/5; gerar cinco alvos pela divisão do orçamento e centralizar os níveis em um único helper |
| `src/lib/portfolio.ts` | Duas zonas de compra positivas, compra abaixo da mínima e pausa entre 0% e 10% | Selecionar os cinco alvos, preservando o cálculo por custo, teto e verificações de integridade |
| `src/pages/Strategy.tsx` | Três linhas no modal e filtro que exclui valores de US$ 10 ou menos | Exibir os cinco níveis, atualizar faixas, cartões, totais e regra de visibilidade das compras |
| `src/pages/Dashboard.tsx` | Usa o mesmo motor de sinais, com universo de ativos e filtro diferentes do radar | Consumir os novos níveis e revisar rótulos, valores e ordenação, preservando o universo atual de ativos |
| `src/pages/Settings.tsx` | Permite editar as três parcelas separadamente | Apresentar os quatro limites positivos e uma prévia das cinco parcelas derivadas do piso e do teto |
| `src/components/StockPositionSettings.tsx` | Prévia por ação com três alvos | Exibir os cinco alvos ajustados pelo peso, incluindo parcela e orçamento da ação |
| `src/lib/i18n.ts` | Textos de configurações e prévia em português e italiano | Atualizar as duas traduções e substituir referências a três parcelas ou a valores diferentes por nível |
| `README.md` e este plano | README descreve a estratégia atual; seções históricas deste plano citam média anual | Documentar a nova regra após a implementação, distinguindo faixa anual e custo da posição |

A lista dos cinco níveis deve ser compartilhada pelo motor, configurações e prévias para evitar divergência entre a explicação da tela e o cálculo. As etiquetas podem identificar “Entrada 1 de 5” até “Entrada 5 de 5”; a intensidade visual pode aumentar nas faixas baixas, sem sugerir que a parcela monetária também aumenta.

### 11.5. Exibição das compras no radar

O filtro atual usa `Math.round(actionAmount * 100) <= 1_000` para ocultar cartões. Sem ajuste, esconderia as cinco parcelas padrão de US$ 10. Apenas mudar `>` para `>=` resolveria o padrão de 100%, mas continuaria ocultando as parcelas de US$ 5 das ações com peso de 50% e os valores menores necessários para completar um alvo.

Proposta para esta implementação: mostrar qualquer compra pendente positiva depois do arredondamento em centavos, a partir de US$ 0,01. Isso torna visíveis os degraus completos, pesos menores e complementos parciais. O radar poderá ter mais cartões de compra de pequeno valor; o texto da página e o estado vazio devem explicar a nova regra.

Aplicar a mudança somente às compras. O filtro de venda acima de US$ 10 e a venda mínima configurada ficam como estão nesta entrega. A revisão geral dos sinais de venda pode ser tratada separadamente.

### 11.6. Configurações antigas e personalização por ação

`loadStrategySettings` combina os padrões com o objeto salvo em `localStorage`. Assim, mudar apenas os padrões no código não atualizaria navegadores que já salvaram 35%, US$ 25 ou US$ 15.

Plano de migração:

1. Identificar a nova estrutura com uma versão da estratégia de compra.
2. Na primeira leitura de uma configuração antiga, converter os campos de compra para os cinco níveis 30/20/10/5/abaixo da mínima e abandonar as três parcelas independentes.
3. Preservar piso, teto, pesos por ticker e todos os parâmetros de venda; não limpar outras preferências do navegador.
4. Gerar as parcelas iguais a partir dos limites preservados. Os US$ 10 são o exemplo dos limites padrão, não um valor fixo para todos os pesos e configurações.
5. Salvar a configuração migrada e tornar a migração idempotente: recarregar ou atualizar o aplicativo não pode restaurar padrões por cima de configurações da nova versão.
6. Validar entradas inválidas, armazenamento ausente ou indisponível e JSON corrompido, mantendo o fallback seguro que o aplicativo já oferece.

Os quatro limites positivos devem obedecer à ordem estritamente decrescente, entre 0% e 100%. Ao editar configurações, impedir faixas sobrepostas ou vazias e exibir uma prévia antes de salvar.

### 11.7. Regras preservadas

- Vendas, piso de valor de mercado, percentuais de venda e filtros de venda atuais.
- Cálculo de quantidade, preço médio, custo e resultados das movimentações.
- Pesos por ação: por exemplo, 50% gera alvos e parcelas pela metade; 200% dobra os valores.
- Suspensão de sinais por dados anuais ausentes, inválidos ou de contingência e demais verificações atuais de integridade.
- Fonte privada da planilha, autorizações de leitura, históricos anuais, TradingView e tratamento de dados no navegador.
- Áreas de FIIs, Cripto, Renda Fixa e Evolução.
- O radar continua considerando somente posições abertas com quantidade e valor atual positivos. O Dashboard mantém o universo de ativos que já consulta; compartilhar o motor não exige igualar as contagens entre telas com universos diferentes.

O piso em dólares limita as vendas na cotação do momento. Ele não garante que uma queda posterior mantenha o valor de mercado acima desse piso, nem obriga novas compras quando o teto de custo já foi atingido.

### 11.8. Sequência de implementação

1. Atualizar o contrato de configurações, a normalização, os padrões e a migração; cobrir a leitura de preferências antigas antes de trocar o motor.
2. Centralizar o cálculo dos cinco alvos e o arredondamento em centavos; adaptar o motor de sinais e seus casos de fronteira.
3. Atualizar Configurações, prévia por ação, modal de níveis, cartões e resumo do Dashboard usando a mesma origem de níveis.
4. Ajustar o filtro de compras e seus textos; manter vendas com o comportamento anterior.
5. Atualizar os testes existentes das regras antigas e acrescentar os cenários relevantes da nova regra.
6. Validar as telas em desktop e largura de celular, em português e italiano, com dados sintéticos; conferir depois o fluxo autenticado, sem publicar dados da carteira.
7. Atualizar README e versão semântica de funcionalidade; executar os checks; fazer commit e push; acompanhar o GitHub Actions e conferir a publicação.

A alteração futura de comportamento deverá incrementar a versão minor. Esta entrega de documentação incrementa apenas a versão patch e fica em uma branch de planejamento, sem publicar a estratégia nova.

### 11.9. Verificações e critérios de aceite

| Verificação | Resultado esperado |
|---|---|
| Valores padrão | Alvos 75/85/95/105/115; cinco parcelas de US$ 10 partindo de custo 65 |
| Limites 30%, 20%, 10%, 5% | Cada limite exato já seleciona o novo nível; testar também cotações imediatamente acima e abaixo |
| Mínima anual | Exatamente 0% seleciona alvo 105; abaixo de 0% seleciona 115 |
| Faixa acima de 30% | Aguardar compra, preservando eventual sinal de venda |
| Degrau já completo | Nenhuma compra adicional na mesma faixa, mesmo com queda do valor de mercado |
| Salto de faixas | Comprar apenas o valor faltante para o alvo atual, respeitando o teto |
| Recuperação | Não recomprar ao retornar a alvos inferiores ao custo já mantido |
| Limites personalizados | Repartir o orçamento em cinco e fechar exatamente no teto, inclusive com diferenças de centavos |
| Pesos 50%, 100%, 200% | Parcelas e alvos proporcionais; gatilhos de preço iguais |
| Radar | Exibir compras de US$ 10, de US$ 5 e complementos positivos menores; ocultar zero e sinais indisponíveis |
| Vendas | Reexecutar regressões de proximidade da máxima, rompimento, piso, parcelas, venda mínima e filtro de exibição |
| Migração | Preservar piso/teto/pesos/vendas e não reaplicar a migração em configuração nova |
| Dados inválidos ou de contingência | Sinal continua suspenso |
| Interface | Cinco níveis coerentes nas telas e traduções; leitura e edição funcionais no celular e por teclado |
| Privacidade | Nenhum dado financeiro ou credencial no artefato público |

Comandos de validação da implementação: `pnpm test`, `pnpm build`, `pnpm verify:privacy`, `pnpm verify:coop` e auditoria de dependências já exigida pelo workflow. O comando agregado do projeto é `pnpm check`.

### 11.10. Verificação realizada no planejamento

- Código da estratégia, persistência de configurações, Dashboard, radar, modal de níveis, prévia por ação, traduções, testes e workflow de publicação inspecionados.
- Checkout sincronizado com a branch principal remota antes de elaborar o plano; versão base do projeto: 1.27.6.
- Site público respondeu HTTP 200 com o aplicativo esperado. A publicação mais recente, “fix: diferencia cores e completa legenda da evolucao”, concluiu com sucesso. Isso não substitui uma inspeção visual das telas privadas autenticadas.
- A inspeção deste planejamento não acessou a carteira na sessão autenticada do site e não alterou a planilha privada.
- A execução inicial de `pnpm check` foi interrompida durante a preparação automática de dependências por uma falha de confiança do certificado do registro npm. A verificação TLS não foi desativada.
- Suíte local executada diretamente com Vitest: 26 arquivos e 177 testes aprovados. Build com TypeScript, Vite e PWA concluído; verificações de privacidade e COOP aprovadas. Essas verificações validam a base atual, não uma implementação dos novos degraus.

Este plano verifica como implementar a regra escolhida. Ele não mede a frequência de rompimentos da mínima nem demonstra que a nova distribuição terá retorno superior à atual.


### 11.11. Execução da implementação — versão 1.28.0

- Cinco alvos compartilhados pelo motor, modal de níveis, configurações e prévia de peso por ação.
- Migração versionada das configurações antigas, preservando piso, teto, pesos e regras de venda; novos limites personalizados não são sobrescritos ao recarregar.
- Compras positivas a partir de um centavo visíveis no radar; filtros e cálculos de venda preservados.
- Parcelas e alvos calculados em centavos; complementos com frações contábeis de centavo limitados para não exceder o teto.
- Prévia das cinco entradas nas configurações em português e italiano, com bloqueio de gatilhos inválidos e tratamento de falha ao salvar.
- Verificação visual realizada em navegador local com dados exclusivamente sintéticos, incluindo as cinco parcelas de US$ 10, uma posição de peso 50% com parcela de US$ 5, um complemento de US$ 0,01, modal de níveis, edição/salvamento e validação de faixas. A conferência em largura de celular cobre rolagem da tabela e controles.
- Validação local concluída: 213 testes em 26 arquivos aprovados; build TypeScript/Vite/PWA e verificações de privacidade e COOP aprovados. Preferências personalizadas foram salvas e preservadas após recarregar na prévia, e os cartões foram conferidos em largura de celular.

A validação com dados sintéticos não substitui a conferência da carteira privada autenticada e não é um teste de rentabilidade da estratégia.

### 11.12. Validação adicional e correção de precisão — versão 1.28.1

A revisão posterior à implementação encontrou uma divergência de um centavo em alguns complementos. Para alvo de US$ 75 e custo de US$ 68,04, a subtração em ponto flutuante podia produzir 6,959999999999994 e reduzir a compra para US$ 6,95 em vez de US$ 6,96. O mesmo erro podia ocultar uma compra pendente de US$ 0,01 quando o custo carregava um ruído binário muito pequeno.

A correção calcula a tolerância usando a magnitude dos operandos da subtração, preservando o arredondamento para baixo de frações contábeis reais. Um custo de US$ 74,991 continua sem compra executável para completar US$ 75; o ruído de representação de US$ 74,99 permite o complemento correto de US$ 0,01.

Verificações acrescentadas:

- 47.505 combinações de custo em centavos e os cinco alvos padrão, com comparação contra diferenças inteiras em centavos, sem divergências após a correção.
- Todos os 491 pesos inteiros permitidos, de 10% a 500%, preservando os cinco alvos e parcelas proporcionais.
- Regressões dos complementos de US$ 6,96, US$ 4,99 e US$ 0,01 e dos resíduos genuinamente inferiores a um centavo.
- Conferência no navegador local dos cartões corrigidos e do total das compras, com dados fictícios e largura de celular.
- Migração de preferências antigas exercitada pelo navegador: os gatilhos passaram para 30/20/10/5, preservando o peso personalizado e a distância de venda configurada.

A suíte completa passou com 225 testes em 26 arquivos. O comando agregado `npm run check` também verifica TypeScript, build Vite/PWA, privacidade e COOP. A validação pública inclui a disponibilidade do site, a versão do aplicativo e o workflow de publicação; a carteira privada autenticada não foi acessada nesta revisão.

### 11.13. Controle de visibilidade das compras — versão 1.29.0

Foi acrescentado um interruptor na Estratégia anual para permitir a consulta de posições que estão nas faixas de compra, mas já completaram o alvo de custo. O filtro começa ativado e a preferência fica salva no navegador. Ao desativá-lo, esses cartões aparecem como **AGUARDAR**, continuam na categoria **Compra** e não aumentam as contagens nem os totais de operações pendentes.

A verificação cobriu clique, teclado, persistência após recarregar, busca, categoria Compra, abertura dos detalhes do ativo e apresentação em largura de celular, usando dados fictícios. A suíte passou com 236 testes. Registro da implementação: commit `eb57568`.

### 11.14. Separação entre faixa de preço e sinal executável — versão 1.29.1

A conferência na sessão autenticada encontrou outro motivo para a lista continuar vazia: os históricos anuais estavam marcados como desatualizados. O motor retornava sinal indisponível antes de selecionar o nível de compra; por isso, o primeiro interruptor não conseguia mostrar esses ativos.

A faixa passou a ser calculada para consulta independentemente da disponibilidade da operação, preservando a prioridade das zonas de venda. O controle recebeu o texto **Ocultar compras sem sugestão**. Com ele desligado:

- Alvos completos mostram **AGUARDAR**.
- Ativos com histórico antigo ou ordem contábil ambígua podem mostrar a faixa de compra, mas mantêm **INDISPONÍVEL**, o motivo da suspensão e a data da referência anual quando conhecida.
- Posições encerradas, preços fora das faixas de compra e cotações ou limites anuais inválidos continuam excluídos.
- Os cartões apenas consultivos não geram ordens nem entram nos totais de compra e venda.

Foram acrescentadas regressões para as cinco entradas, dados antigos, ordem ambígua, histórico inválido e sobreposição com zonas de venda. A suíte passou com 244 testes; a consulta foi conferida na carteira autenticada. Registro da correção: commit `a4ef849`.

### 11.15. Correção da atualização anual e avisos gerais — versão 1.30.0

#### Diagnóstico e correção da origem dos dados

As últimas execuções automáticas haviam preservado os 40 históricos anteriores, sem renovar nenhum deles. A consulta direta ao provedor confirmou que a Massive entregava uma série anual completa com status `DELAYED`, enquanto o importador aceitava apenas `OK`.

O importador passou a aceitar os dois status para fechamentos de dias concluídos. Permaneceram obrigatórias as verificações de ticker, preços positivos, ajuste por desdobramentos, datas únicas, ausência de paginação pendente, quantidade mínima de pregões e cobertura do período solicitado. Respostas de erro ou desconhecidas continuam recusadas. O teste de regressão reproduziu a rejeição antes da correção e passou depois dela.

A documentação do provedor também informa que, desde 07/12/2026, a barra diária pode começar às 21h de Nova York da véspera. A leitura passou a atribuir essas barras ao pregão seguinte, preservando a data correta do último fechamento. Um teste específico cobre a transição. Referência: [Massive — Custom Bars](https://massive.com/docs/rest/stocks/aggregates/custom-bars).

#### Aviso geral de análise incompleta

O aviso da Estratégia anual considera os ativos em carteira que não puderam ser avaliados, os avisos de integridade da base e a falha da última atualização de ações. A cobertura inclui histórico desatualizado, ausente ou inválido, cotação indisponível, cadastro ausente, ordem contábil ambígua e falha inesperada no cálculo de um ativo.

- A mensagem informa que pode haver compras e vendas que não estão sendo apresentadas.
- Os detalhes identificam os ativos afetados, os motivos conhecidos e orientações de recuperação.
- Se parte da carteira falhar, as contagens e os totais ficam identificados como parciais; os sinais válidos continuam disponíveis.
- Se toda a análise estiver bloqueada, as métricas mostram **Total indisponível**, sem apresentar zero como confirmação de ausência de operações.
- Uma lista vazia com falhas mostra **Não foi possível concluir a análise**.
- Falhas ao carregar ou renderizar o aplicativo apresentam uma mensagem geral com opção de recarregar.
- O aviso de falha de atualização é retirado após uma sincronização bem-sucedida; os avisos dos dados são recalculados com a nova base.

Essa cobertura trata falhas detectadas pelo aplicativo; não constitui garantia de identificação de qualquer erro externo ou problema financeiro possível.

#### Execução e validação em 11/12/2026

1. A rotina local foi executada com a correção, mantendo as credenciais na pasta privada e usando os certificados do sistema com `node --use-system-ca scripts/sync-annual-history.mjs`.
2. O resultado foi **40 históricos atualizados, zero indisponíveis e 40 disponíveis**, gravados apenas na aba auxiliar privada.
3. Uma nova leitura pela API do Google Sheets confirmou 40 registros válidos e recentes, sem históricos ausentes, sem históricos de contingência e sem avisos de validação do histórico. Todos cobriam o pregão de **10/12/2026**.
4. A rotina manual no GitHub foi executada depois dessa atualização. Ela reaproveitou os 40 históricos válidos do mesmo dia e terminou com sucesso, sem consultas adicionais desnecessárias ao provedor.
5. O site publicado foi sincronizado na sessão autenticada. A análise de ações ficou sem bloqueios e os sinais voltaram a ser calculados. Um aviso global de validação de outros registros da planilha não foi tratado como falha do histórico anual de ações.
6. Os cenários de aviso parcial, bloqueio total, falha de atualização, erro inesperado de renderização, recuperação por recarregamento e remoção do aviso após normalização foram conferidos no navegador com dados fictícios.

A suíte completa passou com **260 testes em 26 arquivos**. TypeScript, build Vite/PWA, verificação de privacidade e COOP foram aprovados. A publicação no GitHub executou também a auditoria de dependências de produção e concluiu com sucesso. Nenhuma lista de posições, movimentação, saldo ou credencial da carteira foi acrescentada a esta documentação.

Registro da entrega: commit `99aa178`.

- [Publicação validada da versão 1.30.0](https://github.com/edymetal/acoes_controle/actions/runs/48831964896).
- [Execução bem-sucedida da atualização anual](https://github.com/edymetal/acoes_controle/actions/runs/48832564191).

### 11.16. Operação automática e recuperação

Há duas etapas distintas:

| Etapa | Funcionamento |
|---|---|
| Renovação do histórico anual | O workflow **Atualizar histórico anual privado** consulta a Massive e grava a aba **Ações Anual API**, de terça a sábado, com agendamento às 06h35 UTC, após o pregão anterior. Funciona com o site fechado. |
| Leitura pelo site | Ao abrir com autorização Google válida, o aplicativo lê automaticamente a planilha e calcula os sinais. A abertura não dispara uma nova consulta histórica à Massive. |
| Página mantida aberta | Após uma atualização posterior da planilha, usar **Sincronizar planilha agora** ou recarregar para reler os dados. |
| Autorização Google expirada | O usuário pode precisar autorizar novamente a leitura da planilha. |
| Falha no histórico anual | Conferir o workflow, resolver o erro e executar a atualização manualmente; depois sincronizar o site. O botão do site apenas relê os valores salvos. |
| Análise incompleta | Consultar os ativos e motivos no aviso. Uma contagem zero ou lista vazia com falha não confirma ausência de operações. |

O agendamento não garante execução instantânea: indisponibilidade do GitHub, do provedor ou da planilha pode atrasar ou impedir a atualização. A marcação de histórico antigo e os avisos permitem distinguir esses casos de uma análise concluída sem operações pendentes. Não é necessário editar manualmente a mínima, a média ou a máxima na operação normal.

Os resultados de 11/12/2026 são um registro da execução naquele momento. As próximas consultas devem verificar novamente as datas e a integridade dos históricos; esta documentação não substitui essa verificação.

## 12. Estratégia de venda com três saídas

### 12.1. Regra acordada

A versão 1.31.0 introduziu três parcelas de referência. A versão 1.32.1 passou a medir os gatilhos pela posição da cotação no intervalo entre a mínima e a máxima anual. Os padrões usam piso de US$ 65, teto de US$ 115 e faixa negociável de US$ 50.

| Posição da cotação no intervalo anual | Parcela da faixa negociável | Valor padrão | Saldo alvo de mercado |
|---|---:|---:|---:|
| De 90% a menos de 95% | 20% | US$ 10 | US$ 105 |
| De 95% a 100%, incluindo a máxima | 40% | US$ 20 | US$ 85 |
| Acima de 100%, com cotação estritamente acima da máxima | 40% | US$ 20 | US$ 65 |

Em cada faixa, o valor sugerido é o excedente do **valor de mercado atual** sobre o saldo alvo, arredondado para baixo em centavos. Ao pular faixas, vale o saldo do nível atual. Depois de registrar uma venda, o cálculo usa a posição remanescente. Uma valorização posterior pode gerar nova sugestão quando o excedente atingir a venda mínima. A regra usa o saldo da posição na cotação do momento.

### 12.2. Aplicação no site

1. Centralizar as três faixas, as parcelas e os saldos alvo em `src/lib/settings.ts`. O motor de carteira prioriza as zonas de venda quando houver sobreposição e suspende o cálculo se faltarem dados válidos.
2. Aplicar a mesma regra no Dashboard e na Estratégia anual. O radar apresenta vendas que atinjam o mínimo configurado, incluindo a primeira parcela de US$ 10 e os valores menores de ações com peso reduzido.
3. Mostrar os três gatilhos, parcelas e alvos em **Regras de venda** e em **Ver níveis e valores**. A prévia por ação compara as parcelas e os alvos gerais com os valores ajustados ao peso. Os dois primeiros inícios de faixa e percentuais de parcela são editáveis. A terceira parcela é o restante da faixa negociável.
4. Migrar as regras de venda antigas para os novos padrões uma vez. Preservar piso, teto, venda mínima, peso das ações e configurações de compra já migradas.

### 12.3. Critérios de aceite

- Com os valores padrão, conferir os alvos de US$ 105, US$ 85 e US$ 65 e o mínimo inclusivo de US$ 10.
- Cobrir cotações imediatamente abaixo dos gatilhos, exatamente a 90% e 95% do intervalo anual, exatamente na máxima e acima dela.
- Conferir vendas registradas, complementos, saltos de faixa, pesos personalizados e arredondamento no piso.
- Conferir a migração de preferências e as prévias em português e italiano. Reexecutar as regressões das cinco compras.
- Validar testes, build, privacidade e COOP. Atualizar a versão, fazer commit e push e acompanhar o workflow de publicação.

### 12.4. Correção dos gatilhos pela barra anual

A regra anterior aplicava os percentuais sobre o preço da máxima. Assim, com mínima de US$ 80, máxima de US$ 100 e cotação de US$ 92, o preço entrava na primeira faixa de venda mesmo estando em 60% da barra anual. O cálculo agora converte os limites do intervalo em preços com `mínima + (máxima − mínima) × limite / 100`. Nesse exemplo, as duas primeiras faixas começam em US$ 98 e US$ 99. A Estratégia anual, o Dashboard e as prévias usam esses mesmos limites. As preferências salvas mantêm a quantidade de pontos até o topo da barra, e os valores das parcelas e dos alvos continuam conforme o peso da ação.

## 13. Último fechamento quando a cotação atual falta

A versão 1.32.0 grava na aba privada **Ações Anual API** o preço de fechamento associado ao último pregão da série já obtida da Massive. A data continua na coluna G e o preço passa a ser gravado na coluna K. O sincronizador amplia a aba antiga se necessário, atualiza os registros que ainda não têm fechamento e mantém o ritmo de consultas do plano gratuito.

Quando o preço na aba **Ações Base** estiver ausente ou inválido, o cadastro do ativo continua disponível. A Carteira, os detalhes do ativo e o aviso da Estratégia anual mostram o último fechamento disponível e a data do pregão. A posição segue identificada como sem cotação atual. O fechamento fica fora dos cálculos de valor de mercado e dos sinais de compra e venda. Quando o preço atual voltar, ele reaparece nessas telas e volta a alimentar os cálculos aplicáveis.

As verificações cobrem o fechamento correspondente à data mais recente, compatibilidade com registros antigos, cotação atual ausente e recuperação quando a planilha volta a fornecer o preço. A migração ocorre apenas na aba auxiliar privada.

## 14. Referências anuais na versão 1.33.0

A partir da versão 1.33.0, as compras usam a distância percentual acima da mínima e as vendas usam o percentual da máxima. Essas regras substituem o cálculo pelo intervalo entre mínima e máxima descrito nas versões anteriores. Por exemplo, com mínima de US$ 80, máxima de US$ 100 e cotação de US$ 92, o cartão mostra 15% acima da mínima e 92% da máxima.

Na sobreposição acima da mínima, a venda tem prioridade e o radar mostra as duas medidas em um único cartão. Na mínima e abaixo dela, valem a quarta e a quinta entradas, respectivamente. O Dashboard e o radar compartilham os mesmos cálculos. A mudança preserva os gatilhos configurados, as parcelas, os pesos e os alvos.
