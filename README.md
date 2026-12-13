# Controle de Investimentos

Dashboard moderno para acompanhar, em áreas separadas, carteiras de ações americanas, fundos imobiliários (FIIs) e criptomoedas a partir de uma planilha Google Sheets privada. O site é estático, responsivo e publicado gratuitamente no GitHub Pages.

O site pode ser instalado como aplicativo pelo Chrome no celular. Após abrir a página publicada, use **Adicionar à tela inicial** ou **Instalar app** no menu do navegador.

## Site

Quando o GitHub Pages estiver ativo, o endereço será:

**https://edymetal.github.io/acoes_controle/**

## Funcionalidades

- Dashboard com patrimônio, custo atual, compras acumuladas, lucro realizado, resultado em aberto e resultado total.
- Carteira atual com quantidade, preço médio, cotação, custo, valor de mercado, participação e rentabilidade.
- Histórico pesquisável e paginado, com lucro por venda e agrupamento por ação.
- Estratégia anual com cinco entradas de compra e três saídas de venda por faixa de preço.
- Detalhes padronizados ao clicar no código do ativo em Carteira, Movimentações e Estratégia anual, com gráfico de períodos selecionáveis, posição e histórico de operações.
- Gráficos de distribuição da carteira e impacto por posição.
- Interface responsiva para desktop, tablet e celular.
- Área independente de FIIs com visão geral, carteira em reais e histórico de compras e vendas.
- Área independente de Cripto em dólares para Bitcoin, Ethereum e BNB, com visão geral, carteira e movimentações.
- Área independente de Renda Fixa, com valores em reais, total projetado de imposto de renda, prazo total em dias, conversão secundária em dólares, carteira com detalhes completos de cada ativo e escada de vencimentos para os 12 meses.
- Evolução do capital investido consolidado em USD ou BRL, com períodos configuráveis, composição histórica por classe, cobertura dos dados e suporte a benchmarks normalizados.
- Carregamento privado direto da planilha após autorização Google de somente leitura.
- Sincronização imediata pelo botão de atualizar, sem publicar uma cópia dos dados no GitHub Pages.
- Indicadores explícitos de avaliação parcial quando uma posição está sem cotação, sem converter o custo da posição em prejuízo fictício.
- Suspensão automática dos sinais quando as estatísticas anuais precisaram ser reaproveitadas de uma atualização anterior.

## Arquitetura atual

```text
GitHub Actions ── testes, auditoria e build do aplicativo
        │
        ▼
GitHub Pages ── HTML, CSS, JavaScript e imagens

Conta Google autorizada
        │ Google Identity Services · OAuth 2.0 · spreadsheets.readonly
        ▼
Credencial Firebase no navegador ── Google Sheets API ── dados mantidos em memória
                  │
                  └── token temporário no sessionStorage da aba
```

O artefato do GitHub Pages não contém movimentações, posições ou valores financeiros. Ao autorizar a planilha, o navegador usa o modelo de token do Google Identity Services para solicitar o escopo `spreadsheets.readonly`, transforma o token em uma credencial Firebase e lê somente os intervalos documentados. O fluxo não usa o polling de janela do `signInWithPopup`. O token de acesso temporário é mantido no `sessionStorage` da aba até expirar, permitindo atualizar a página sem repetir a autorização. Tokens expirados, inválidos ou rejeitados são removidos automaticamente; os dados financeiros continuam somente em memória e fora do cache do PWA.

Como o GitHub Pages não oferece configuração de cabeçalhos HTTP, o service worker do PWA acrescenta `Cross-Origin-Opener-Policy: same-origin-allow-popups` às respostas de navegação que controla. Na primeira visita, o aplicativo recarrega uma única vez quando o worker assume o controle; isso mantém a comunicação exigida pelo popup OAuth e elimina os avisos de acesso bloqueado a `window.closed`.

A conta de serviço continua disponível apenas para diagnóstico local pelo comando `pnpm sync:data`. A credencial permanece em `auth/`, e os arquivos resultantes são gravados em `private-data/`; ambas as pastas são ignoradas pelo Git.

### Fonte de dados autenticada

Por padrão, o frontend lê a planilha privada diretamente. Opcionalmente, `VITE_DATA_BASE_URL` pode apontar para um backend que valide o token Firebase recebido em `Authorization: Bearer <token>` e devolva os quatro contratos JSON.

Os JSONs foram removidos da branch atual e do artefato publicado. O aplicativo também apaga o antigo cache `investment-data` ao iniciar. As versões anteriores ainda existem no histórico Git até que seja feita uma reescrita coordenada do repositório; essa operação exige force push e deve ser aprovada separadamente.

## Intervalos lidos

| Finalidade | Aba | Intervalo |
|---|---|---|
| Compras | `Ações Hist` | `F25:J1000` |
| Vendas | `Ações Hist` | `AJ25:AM1000` |
| Ativos, cotações e preços dos últimos 365 dias | `Ações Base` | `H12:Q1000` |
| Estatísticas anuais e último fechamento por ação | `Ações Anual API` | `A2:K1000` |
| Compras de FIIs | `FII Hist` | `F24:I1000` |
| Vendas de FIIs | `FII Hist` | `AJ85:AN1000` |
| Fundos e cotações atuais | `FII BASE` | `A16:G1000` |
| Cotação do dólar para conversão dos FIIs | `Dólar` | `G5` |
| Compras e vendas de cripto | `Cripto` | `A1:L1000` |
| Cotações atuais de Bitcoin, Ethereum e BNB | `Cripto Base` | `D2:E13` |
| Históricos anuais de compras, vencimentos e resultados de renda fixa | `Fixa Hist` | `B6:Q` |
| Cotação do dólar para conversão da renda fixa | `Dólar` | `G5` |
| Cotações, câmbio e benchmarks capturados diariamente | `Evolução Hist` | `A2:H100000` |

Planilha: `1cdPXA3O0DoSfOILOpc7GZjWHI7tHnhgRH9aMXdU-_F0`

Conta de serviço com acesso leitor: `sheetfiis@meuprojetofiis.iam.gserviceaccount.com`

## Cálculos

O motor consolida as movimentações cronologicamente usando custo médio móvel:

- compra: adiciona quantidade e custo;
- venda: baixa a quantidade pelo preço médio vigente;
- lucro realizado: valor da venda menos o custo baixado;
- lucro por venda: receita daquela operação menos o custo médio baixado na data da venda;
- resultado em aberto: valor de mercado menos o custo das posições atuais;
- resultado total: lucro realizado mais resultado em aberto.

O painel mostra separadamente o total histórico comprado e o custo ainda aberto para evitar ambiguidade em “total investido”.

No consolidado, ações, FIIs e cripto entram pelo valor de mercado atual. Como a planilha ainda não fornece saldo atualizado ou marcação a mercado para a renda fixa, essa classe entra apenas pelo principal aplicado, identificado como uma aproximação do valor atual. Valor bruto, valor líquido, lucro e retorno da renda fixa permanecem separados e rotulados como projeções no vencimento. A projeção não é somada ao resultado consolidado.

A renda fixa lê os blocos anuais de compras da aba `Fixa Hist`. O total de dias corridos é calculado entre a compra e o vencimento. O prazo em meses é exibido quando a coluna J do bloco informa essa unidade. A Visão Geral e a Escada de Vencimentos mostram a cobertura de 2027 a 2030, inclusive nos anos sem pagamentos previstos. A carteira inclui todos os anos com vencimentos ativos, além do ano atual e dos dois seguintes.

Quando há compra e venda do mesmo ativo no mesmo dia, a data é suficiente para o cálculo. O motor usa o horário preservado ou a ordem da fonte quando essas informações existem; na ausência delas, aplica de forma estável as compras antes das vendas. A falta de horário não bloqueia posição, custo, valor de mercado, lucros, rentabilidades ou sinais.

### Saúde e contingência dos dados

- Uma posição aberta sem cotação continua na carteira, mas seu preço, valor de mercado e resultado aparecem como indisponíveis.
- Os totais de patrimônio passam a ser identificados como valores conhecidos e parciais até que todas as posições tenham cotação.
- Resultado em aberto, resultado total e rentabilidade não são apresentados como definitivos enquanto a avaliação estiver parcial.
- Compras e vendas do mesmo ativo na mesma data continuam nos cálculos mesmo sem horário; o desempate padrão processa as compras antes das vendas.
- Quando a faixa anual atual é inválida, a sincronização preserva a data do último histórico válido, marca o dado como contingência e suspende o respectivo sinal.
- Leituras da API do Google Sheets usam limite de tempo e até três tentativas para erros transitórios (`408`, `429` e `5xx`), com espera exponencial e aleatória entre as tentativas.
- Antes dos cálculos, os quatro contratos são validados em runtime tanto no carregamento via backend quanto na leitura direta da planilha. A validação rejeita datas e horários impossíveis, números fora do domínio, IDs/tickers duplicados, contagens divergentes e relações financeiras essenciais incoerentes.
- Na renda fixa, uma inconsistência isolada entre os campos complementares bruto/IR e o valor líquido não bloqueia toda a carteira: esses campos são ignorados no registro afetado, o valor líquido conciliado com principal e lucro é preservado e um aviso claro oferece detalhes sobre a linha, as células e a correção necessária.

## Evolução do capital investido

O módulo de evolução é opcional e isolado das quatro bases atuais. Ele só lê o histórico quando a página **Evolução** é aberta; uma aba ausente ou inválida não interfere no restante do aplicativo.

As posições de cada data são reconstruídas pelo custo efetivamente mantido. Compras e novos aportes aumentam a curva; vendas reduzem somente o custo médio baixado da posição; e vencimentos retiram o principal da renda fixa. Cotações de mercado não alteram a série. Mesmo antes da primeira captura diária, o sistema cria pontos com as datas e movimentações já registradas em `Ações Hist`, `FII Hist`, `Cripto` e `Fixa Hist`.

A aba `Evolução Hist` complementa a linha do tempo com datas de fechamento, câmbio e benchmarks, evitando duplicar totais ou regras financeiras na planilha. Cada aporte convertido preserva o câmbio disponível na data da operação, portanto uma oscilação cambial posterior também não reduz o capital já registrado. O ponto mais recente é calculado em memória com as movimentações atuais. A renda fixa entra pelo principal ativo em cada data, sem incluir lucros futuros.

Para iniciar a captura:

1. Abra a planilha privada em **Extensões → Apps Script**.
2. Copie o conteúdo de `scripts/evolution-snapshot.gs` para o projeto vinculado à planilha.
3. Execute `setupEvolutionHistory` uma vez e autorize o script.
4. Confirme que a aba `Evolução Hist` recebeu a primeira captura.

O acionador roda diariamente por volta de 23h30 no fuso `America/Sao_Paulo`. Uma nova execução no mesmo dia substitui a captura anterior, sem duplicá-la.

Benchmarks são opcionais. Para registrá-los, crie a aba `Evolução Benchmarks` com as colunas `Código`, `Moeda` e `Valor` a partir da linha 2. Cada código válido será capturado diariamente e normalizado em 100 pela interface.

A variação exibida representa capital investido, não valor de mercado, TWR ou XIRR. O histórico permanece apenas na planilha privada, não é publicado, persistido pelo aplicativo ou armazenado no cache do PWA.

## Detalhes do ativo

Em Carteira, Movimentações e Estratégia anual, o código de cada ativo abre a mesma janela com o gráfico interativo de cotações, os preços anuais da planilha, a posição atual, os totais comprados/vendidos, os resultados e o histórico de operações paginado. O gráfico começa em um ano e permite escolher 1 dia, 5 dias, 1 mês, 6 meses, o ano corrente, 1 ano, 5 anos ou todo o histórico disponível. O link do Google Finance acompanha o período escolhido. Os preços anuais da planilha e o histórico de operações mantêm seus próprios períodos. Em Movimentações, a consulta também funciona nas linhas agrupadas e para posições encerradas, incluindo todas as operações do ativo independentemente dos filtros da tabela. Na Estratégia anual, somente ativos com quantidade e valor atual maiores que zero são exibidos e considerados nas contagens e nos totais dos sinais. Resultados com contabilidade ambígua ou cotação ausente permanecem identificados como indisponíveis.

O gráfico usa o widget Symbol Overview da TradingView em um iframe de outra origem, carregado somente ao abrir os detalhes. Apenas o código público, a bolsa e o período do ativo são enviados ao provedor; movimentações, valores da carteira e tokens de autenticação não são enviados. A integração preserva a atribuição da TradingView e pode exibir cotações com atraso ou diferentes da planilha. O gráfico do Google Finance bloqueia incorporação em outros sites (`X-Frame-Options: SAMEORIGIN`), por isso a janela oferece um link direto para o ativo no Google Finance. Bolsas não reconhecidas oferecem consulta pelo Google sem selecionar outro mercado automaticamente.

Referência do gráfico: [TradingView Symbol Overview](https://www.tradingview.com/widget-docs/widgets/charts/symbol-overview/).

### Cotação opcional das ações USA na abertura

No modo de leitura direta da planilha, a abertura ou recarga do app consulta uma vez um executável privado do Google Apps Script. O script recebe apenas os símbolos de Ações Base. A [Alpaca Basic](https://docs.alpaca.markets/us/docs/about-market-data-api) permite 200 chamadas históricas por minuto. Para 38 ações normalmente são duas consultas, uma ao [calendário](https://docs.alpaca.markets/us/reference/legacycalendar) e uma às [barras de um minuto](https://docs.alpaca.markets/us/reference/stockbars) em lote, com paginação se necessária. Aplicam-se também as [cotas do Apps Script](https://developers.google.com/apps-script/guides/services/quotas).

O preço é o fechamento da última barra regular disponível na janela de até 15 minutos completos anterior ao [corte SIP de 15 minutos](https://docs.alpaca.markets/us/docs/market-data-faq). O horário NY indica o início da barra. Antes de haver uma barra liberada no dia, em feriados e fins de semana, vale o último pregão disponível. O calendário considera horários reduzidos. A barra final pode diferir do fechamento oficial.

Uma cotação ausente ou inválida mantém o valor da ação em Ações Base. Sem configuração, com erro geral ou após 15 segundos sem resposta, vale a planilha inteira. A planilha não informa hora por cotação. A sincronização manual relê os preços da planilha e a próxima abertura volta a consultar a Alpaca. Não há agendamento de cotações, envio de ordens ou gravação de preços no GitHub.

#### Ativação pelo proprietário

1. Crie um projeto **independente e privado** em [Apps Script](https://script.google.com/), separado do coletor de evolução. Cole [alpaca-quotes.gs](scripts/alpaca-quotes.gs) no editor. Não compartilhe o projeto com editores.
2. Nas configurações do script, associe o número do mesmo projeto Google Cloud padrão do cliente OAuth do app. Ative a Apps Script API nesse projeto e inclua o escopo `https://www.googleapis.com/auth/script.external_request` na configuração de consentimento. Se estiver em teste, autorize a conta do proprietário.
3. Em **Propriedades do script**, grave `APCA_API_KEY_ID` e `APCA_API_SECRET_KEY` de uma conta Alpaca **Paper**. O calendário usa o host Paper. Nunca coloque essas chaves em arquivos, variáveis VITE ou no navegador do app.
4. Em Implantar, crie um **Executável da API** com acesso **Somente eu** na conta que abre o app. Consulte os [pré-requisitos](https://developers.google.com/apps-script/api/how-tos/execute) e copie o [ID da implantação](https://developers.google.com/apps-script/api/reference/rest/v1/scripts/run).
5. No GitHub, em Settings → Secrets and variables → Actions → Variables, configure apenas o ID público em `VITE_ALPACA_DEPLOYMENT_ID`. Republique o Pages e abra uma nova sessão para conceder o escopo. Confira a fonte em Carteira. Para desativar, remova a variável e republique.

GitHub Secrets só ficam disponíveis durante a execução autorizada de um workflow. O site estático não pode lê-los sob demanda. A autorização Google restringe a consulta ao proprietário sem incluir um token do GitHub no site.

### Histórico anual gratuito

O Google bloqueia o acesso pela API aos históricos calculados com `GOOGLEFINANCE`, mesmo quando as fórmulas funcionam dentro da planilha. A integração Massive contorna essa ausência consultando os fechamentos diários dos últimos 365 dias concluídos, ajustados por desdobramentos. Mínima, média aritmética e máxima usam os fechamentos, preservando o cálculo das fórmulas originais; máximas e mínimas intradiárias não entram no cálculo. Respostas `OK` e `DELAYED` são aceitas somente quando os dados passam pelas mesmas verificações de ticker, ajuste, preços, datas, unicidade e cobertura anual; status de erro continuam recusados. As barras iniciadas às 21h de Nova York são atribuídas ao pregão seguinte, conforme a sessão noturna da Massive. A cotação atual é independente do histórico anual.

O workflow `Atualizar histórico anual privado` atualiza a aba auxiliar `Ações Anual API` de terça a sábado, após o encerramento do pregão anterior nos EUA. A chave `MASSIVE_API_KEY` e a credencial já existente `GOOGLE_SERVICE_ACCOUNT_JSON` ficam nos secrets do repositório. A conta de serviço precisa poder editar a planilha. O navegador continua com autorização Google de somente leitura; nenhum token Massive, valor da carteira ou arquivo de histórico é publicado no GitHub Pages. Os logs da atualização mostram apenas contagens.

O mesmo workflow guarda o preço do **último fechamento** da Massive na coluna K e usa a data do pregão já gravada na coluna G. Quando falta a cotação atual nas duas fontes, a Carteira, os detalhes do ativo e o aviso da Estratégia anual exibem esse preço com a data como referência. O ativo continua sem valor de mercado atual e com os sinais suspensos até a próxima cotação válida. A leitura aceita registros antigos sem fechamento e o primeiro ciclo após a mudança preenche a nova coluna com as consultas anuais já usadas pela integração.

Ao abrir com autorização Google válida, o site lê a planilha automaticamente. Essa leitura não dispara uma consulta histórica nova à Massive. Se a página permanecer aberta durante uma atualização posterior, use **Sincronizar planilha agora** ou recarregue para buscar os novos valores. Uma autorização expirada pode exigir nova interação com o Google. O [registro completo da implementação, correções e validações](PLANO_PROJETO.md#1113-controle-de-visibilidade-das-compras--versão-1290) inclui o diagnóstico da atualização, os avisos gerais e o procedimento de recuperação.

O plano Stocks Basic permite cinco consultas por minuto e dois anos de histórico. O script espaça as chamadas em pelo menos 13 segundos, aguarda após um limite HTTP 429 e reaproveita consultas válidas do mesmo dia. Falhas parciais preservam os últimos registros e fazem o workflow sinalizar falha. Históricos incompletos, com menos de 200 pregões, sem cobertura anual ou com dados inconsistentes são recusados. Dados sem atualização por mais de 72 horas, ou com o último pregão há mais de sete dias, aparecem como contingência e suspendem os sinais da estratégia até uma leitura válida.

Para atualizar localmente, configure `MASSIVE_API_KEY` ou coloque a chave em `auth/massive-api-key.txt` (pasta ignorada pelo Git) e execute `npm run sync:annual`. A execução escreve apenas a aba auxiliar privada e preserva as fórmulas originais. Também é possível executar o workflow manualmente no GitHub Actions.

Referências: [Histórico Massive](https://www.massive.com/docs/rest/stocks/aggregates/custom-bars), [plano Stocks Basic](https://massive.com/pricing?product=stocks) e [restrição do GOOGLEFINANCE](https://support.google.com/docs/answer/3093281?hl=pt-BR).

## Estratégia anual

A compra mede quanto a cotação `P` está acima da mínima anual `L` pela fórmula `(P − L) / L × 100`. A venda mede qual percentual da máxima anual `H` a cotação atingiu pela fórmula `P / H × 100`. Os cartões mostram as duas referências e destacam a que define a faixa atual.

O orçamento adicional de compra é a diferença entre o teto e o piso configurados, dividido em cinco parcelas iguais. Com piso de US$ 65 e teto de US$ 115, são cinco parcelas de US$ 10 e os seguintes alvos de custo:

| Distância acima da mínima anual | Alvo de custo acumulado |
|---|---:|
| Acima de 20% até 30%, inclusive | US$ 75 |
| Acima de 10% até 20%, inclusive | US$ 85 |
| Acima de 5% até 10%, inclusive | US$ 95 |
| De 0% até 5%, inclusive | US$ 105 |
| Abaixo da mínima (menos de 0%) | US$ 115 |

Exatamente 30%, 20%, 10% e 5% já selecionam o novo nível. Na mínima exata, vale o quarto alvo. Abaixo dela, vale o quinto. Se a cotação acima da mínima estiver nas duas faixas, a venda tem prioridade mesmo sem operação pendente. Nesse caso, o radar exibe um único cartão com um aviso sobre a sobreposição. Histórico ausente, inválido ou de contingência e cotação indisponível suspendem o sinal.

O radar e o Dashboard comparam a cotação com o preço de cada limite antes de arredondar os números para exibição. Por exemplo, com mínima de US$ 50,03 e máxima de US$ 123,76, a primeira entrada começa em US$ 65,039 (30% acima da mínima) e a primeira saída em US$ 111,384 (90% da máxima). Os cartões mostram os limites de preço com até quatro casas decimais.

A compra sugerida corresponde ao alvo da faixa atual menos o custo da posição em aberto, nunca abaixo de zero nem acima do teto configurado. Uma queda no valor de mercado não reduz esse custo. Se a cotação pular faixas, o sistema sugere diretamente o valor necessário para completar o alvo atual; se o custo já alcançou esse alvo, aguarda. Alvos acumulados são calculados em centavos e o quinto coincide com o teto disponível. Quando o orçamento não for divisível por cinco centavos, as parcelas podem diferir em um centavo. Complementos sobre custos com frações de centavo são arredondados para baixo, sem ultrapassar o alvo.

Por padrão, o radar mostra todas as posições abertas com cotação e limites anuais válidos que estejam em alguma faixa de compra ou venda. A faixa neutra fica de fora. O interruptor **Somente com sugestão** restringe a lista às operações pendentes. O navegador mantém a escolha salva, inclusive a do antigo filtro **Ocultar compras sem sugestão**.

O cartão exibe **AGUARDAR** se o alvo de compra já foi atingido, se a posição não supera o saldo alvo de venda ou se o excedente é insuficiente. Sinais suspensos por histórico desatualizado ou ordem contábil ambígua mostram **INDISPONÍVEL** e o motivo da suspensão. Esses cartões ficam fora das contagens e dos totais de operações pendentes.

**Operação agora** mostra um único valor para **COMPRAR AGORA** ou **VENDER AGORA**. As compras pendentes começam em **US$ 0,01**. Nas vendas, o radar usa a **venda mínima configurada**, inclusive o valor exato, com ajuste pelo peso da ação. **Ver níveis e valores** mostra as parcelas e os alvos de compra e venda.

Se algum ativo em carteira não puder ser avaliado, houver registros inconsistentes ou a última atualização de ações falhar, o radar exibe um **aviso de análise incompleta** com o impacto nas compras e vendas. Os detalhes identificam os ativos afetados, os motivos conhecidos e orientações para resolver. Contagens e totais ficam identificados como parciais; se todos os ativos estiverem sem análise, mostram **indisponível**. Uma lista vazia nesses casos informa que não foi possível concluir a análise. Falhas inesperadas de exibição também apresentam uma tela de erro com opção de recarregar, em vez de uma tela vazia. O aviso desaparece quando os dados e o processamento voltam ao normal.

Em **Configurações → Ações → Regras de compra**, os quatro limites positivos são editáveis em ordem estritamente decrescente. A quinta entrada permanece abaixo da mínima anual. Os valores das cinco parcelas são derivados automaticamente do piso, teto e peso da ação, com prévia antes de salvar. Configurações antigas são migradas uma única vez para os gatilhos 30/20/10/5; piso, teto, pesos e parâmetros de venda são preservados. Os três valores de parcelas da estratégia antiga deixam de ser usados.

Os gatilhos de venda usam o percentual da máxima anual. A faixa negociável em dólares é a diferença entre teto e piso. Com teto de US$ 115 e piso de US$ 65, as três saídas dividem os US$ 50 em 20%, 40% e 40%.

| Faixa de venda | Parcela de referência | Saldo alvo de mercado |
|---|---:|---:|
| De 90% a menos de 95% da máxima anual | US$ 10 | US$ 105 |
| De 95% a 100% da máxima anual, inclusive | US$ 20 | US$ 85 |
| Acima de 100%, com cotação acima da máxima | US$ 20 | US$ 65 |

O sinal de venda é o excedente sobre o saldo alvo da faixa atual, arredondado para baixo em centavos. Se a ação entra direto na segunda faixa com US$ 115 de valor de mercado, o excedente é US$ 30. Uma venda parcial reduz o valor pendente, e uma nova valorização pode voltar a gerar sugestão se atingir a venda mínima.

O filtro **Venda** reúne as três faixas de saída. **Rompimento** mostra apenas as posições acima da máxima anual. As vendas pendentes em rompimento já estão incluídas em **Vender agora**. A busca e os filtros alteram apenas a lista de cartões. Os totais continuam representando o radar inteiro.

Ao editar os valores gerais em **Configurações → Ações**, o site exige piso de US$ 1 a US$ 10.000, teto entre o piso e US$ 20.000 e venda mínima de US$ 0 a US$ 10.000. Valores fora desses limites impedem o salvamento até a correção. Os pesos por ação são aplicados depois dessa validação.

Em **Configurações → Ações → Regras de venda**, os inícios das duas primeiras faixas e os percentuais das primeiras parcelas são editáveis. O restante da faixa negociável fica para o rompimento. As configurações salvas foram mantidas. Os padrões de 10% e 5% abaixo da máxima correspondem a 90% e 95% da máxima.

Em **Configurações → Ações → Posição por ação**, selecione um ativo e defina um peso entre 10% e 500% do padrão geral: 50% reduz os valores à metade, 100% usa o padrão e 200% dobra o tamanho da posição. O peso ajusta proporcionalmente piso, teto, parcelas e alvos de compra, faixa negociável e venda mínima; os gatilhos de preço e percentuais de venda continuam iguais. A prévia compara os valores gerais com os valores da ação antes de salvar. Por exemplo, com peso de 200%, o piso padrão passa de US$ 65 para US$ 130, o teto de US$ 115 para US$ 230 e os alvos de compra passam a US$ 150, US$ 170, US$ 190, US$ 210 e US$ 230, com cinco parcelas de US$ 20.

Após **Salvar configurações**, Dashboard e Estratégia anual passam a usar o peso da ação nos sinais. Os cartões mostram peso, piso e teto; em **Ver níveis e valores**, o seletor permite consultar os cálculos de cada ativo. As preferências ficam salvas neste navegador e podem ser removidas individualmente ou por **Restaurar padrões**. O peso é relativo ao padrão da estratégia, não representa uma participação fixa no patrimônio. Reduzir o peso não executa vendas: os sinais continuam respeitando as zonas de preço, o piso e a posição disponível.

Os sinais são indicadores matemáticos e não constituem recomendação de investimento.

## Desenvolvimento local

Requisitos: Node.js 24 e pnpm 11.

```bash
pnpm install
cp .env.example .env
pnpm dev
```

Preencha `VITE_FIREBASE_API_KEY` no `.env` antes de iniciar o site. A chave deve pertencer ao aplicativo Web do Firebase usado pelo projeto e aceitar a origem local. `VITE_GOOGLE_OAUTH_CLIENT_ID` é opcional e permite substituir o cliente OAuth público padrão; a origem exata do servidor local precisa estar autorizada nesse cliente. Deixe `VITE_DATA_BASE_URL` vazia para usar a leitura privada direta da planilha.

O comando opcional `pnpm sync:data` gera uma cópia local em `private-data/` para diagnóstico. O sincronizador procura uma credencial nesta ordem:

1. conteúdo JSON em `GOOGLE_SERVICE_ACCOUNT_JSON`;
2. caminho informado em `GOOGLE_APPLICATION_CREDENTIALS`;
3. primeiro arquivo `.json` dentro de `auth/`.

Para testar um backend autenticado, preencha também `VITE_DATA_BASE_URL`. O backend precisa permitir CORS para a origem local e validar o token Firebase; não basta hospedar os mesmos arquivos em outra URL pública.

Comandos úteis:

```bash
pnpm test       # testes dos contratos, sincronização e motor financeiro
pnpm build      # verificação TypeScript e build de produção
pnpm check      # testes + build + verificações de privacidade e COOP
```

## Configuração no GitHub

1. Em **Settings → Pages → Build and deployment**, selecione **GitHub Actions**.
2. Em **Settings → Secrets and variables → Actions → Secrets**, mantenha `VITE_FIREBASE_API_KEY`.
3. Opcionalmente, defina `VITE_DATA_BASE_URL` em **Variables** para usar um backend autenticado.
4. Se trocar o cliente OAuth, defina `VITE_GOOGLE_OAUTH_CLIENT_ID` em **Variables** e autorize a origem do GitHub Pages no Google Cloud.
5. Execute manualmente o workflow **Validar e publicar no GitHub Pages** ou envie um commit para `main`.

O workflow publica apenas o aplicativo depois que testes, auditoria de dependências e build terminam com sucesso. Ele não recebe credenciais da planilha e não gera datasets financeiros.

Para publicar o login, defina `VITE_FIREBASE_API_KEY` em **Settings → Secrets and variables → Actions → Secrets** com uma chave Web nova do Firebase. Restrinja essa chave no Google Cloud às APIs e origens necessárias.

## Estrutura

```text
src/
  components/       layout e componentes compartilhados
  lib/              cálculos financeiros, sinais e formatadores
  pages/            Dashboard, Carteira, Movimentações e Estratégia
scripts/
  google-sheets-client.mjs
  sync-data.mjs     diagnóstico local; grava somente em private-data/
private-data/       saída local ignorada pelo Git
.github/workflows/
  deploy-pages.yml
```

O planejamento detalhado e os critérios de aceite estão em [`PLANO_PROJETO.md`](PLANO_PROJETO.md).
