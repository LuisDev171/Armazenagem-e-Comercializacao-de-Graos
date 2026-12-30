# Armazenagem e Comercialização de Grãos

Estoque de grãos por silo, armazém e silo bolsa, com entradas, vendas e perdas. Mostra quanto há de cada cultura em cada local, avisa quando um local está quase cheio, quando entrou grão úmido e quando há estoque parado, e calcula a receita e o preço médio por saca das vendas. Funciona sem internet e sincroniza entre aparelhos.

![Estoque](prints/1-estoque.jpg)

## O que faz
- **Locais de armazenagem** (silo, armazém, silo bolsa ou armazém de terceiros) com capacidade em sacas de 60 kg.
- **Entrada de grão** com cultura, sacas, umidade e número do romaneio ou nota. O app não deixa passar da capacidade do local.
- **Venda** com preço por saca, comprador e contrato ou nota. O app não deixa vender mais do que há no local.
- **Perda** (quebra técnica, grão ardido) com o motivo.
- **Estoque calculado:** entradas − vendas − perdas, por local e por cultura, também em toneladas.
- **Alertas:** local com 95% da capacidade ou mais, entrada recente com umidade acima de 14%, e grão sem movimento há 60 dias ou mais.
- **Vendas do mês:** receita, sacas vendidas, preço médio ponderado, resumo por cultura e lista de vendas.
- **Perfis:** `dono` e `gerente` fazem tudo. `campo` (recebimento) só **lança entrada de grão** e vê o estoque. Não lança venda nem perda e não vê preços nem a tela de vendas.
- **Planilhas CSV** do estoque por local e de todos os movimentos; cópia de segurança em JSON.
- **Offline primeiro**, com sincronização por Supabase (opcional).

## Como os números são calculados
O estoque, a ocupação e os totais **não ficam gravados**: são calculados a partir dos locais e dos movimentos. Excluir um lançamento errado refaz tudo, e dois aparelhos nunca brigam por um total. Não é possível excluir uma entrada cujo grão já saiu (venda ou perda): exclua primeiro a saída.

## Usar só neste aparelho
Abra `index.html` por um servidor estático (por exemplo `python3 -m http.server`) ou publique no GitHub Pages. Sem configurar a nuvem, o app roda no modo local e guarda os dados no navegador. Em **Ajustes > Carregar exemplos** (ou na tela Locais, vazia) você vê o app preenchido.

## Ligar a nuvem (Supabase)
1. Crie um projeto gratuito em supabase.com.
2. Em **SQL Editor**, cole `supabase/schema.sql` e execute.
3. Em **Authentication > Providers > Email**, desligue o cadastro aberto se quiser que só o dono convide pessoas.
4. Em **Project Settings > API**, copie a *Project URL* e a chave *anon* para `js/config.js`:
   ```js
   window.AGRO_CONFIG = { url: "https://SEU-PROJETO.supabase.co", anon: "SUA_CHAVE_ANON" };
   ```
5. No app, **Primeira vez? Criar conta**. A primeira conta vira **dono**.
6. Para convidar alguém, crie o usuário em **Authentication > Users** com este *user metadata*:
   ```json
   { "propriedade_id": "ID-DA-PROPRIEDADE", "role": "campo", "nome": "Marcos" }
   ```
   O convidado nunca vira dono. O ID da propriedade está na tabela `propriedades`.

A chave `anon` pode ficar no código. A proteção está nas regras de linha (RLS) do `schema.sql`: cada propriedade só vê os próprios dados, e o perfil campo só consegue inserir entrada de grão, sem preço. Não cadastra local, não lança venda nem perda e não edita nada.

## Sincronização
Cada registro tem um `id` único. Alterações vão para uma fila e são enviadas em lotes, depois o app baixa o que mudou. Se duas pessoas editarem o mesmo registro, vale a última edição que chegar ao servidor. Exclusões são lógicas (`deleted = true`).

## Testes
`tests/test_graos.py` roda 50 verificações no Chromium (Playwright): cadastro e validações, capacidade do local, entrada acima da capacidade, venda acima do estoque, umidade inválida, data futura, perda sem motivo, exclusão que deixaria o estoque negativo, valores do exemplo (estoque, ocupação, alertas, receita e preço médio), CSV, XSS, login, perfis, offline, sessão expirada e bloqueio de venda para o perfil campo no servidor. A parte de nuvem usa `tests/mock_supabase.py`, que imita o Supabase com as mesmas regras.

```
pip install playwright && playwright install chromium
python3 tests/test_graos.py
```

O `schema.sql` e as regras por perfil também foram testados em um Postgres 16 local.

## Limites (leia antes de usar)
- **Não foi testado em um Supabase de verdade.** Os testes usaram servidor simulado e Postgres local. Na primeira configuração, confira login, uma entrada e a sincronização com dois aparelhos.
- **Tudo em sacas de 60 kg.** O app não converte umidade, impureza nem desconto de classificação: lance as sacas já líquidas. Os limites dos alertas (95%, 14% de umidade, 60 dias) são regras simples e não substituem a orientação técnica de secagem e armazenagem.
- **A receita é a bruta das vendas lançadas.** Não desconta frete, Funrural, impostos nem prazo de pagamento, e não controla contratos a receber ou a termo.
- **Estoque por quantidade, não por lote.** Não rastreia qual entrada originou cada venda.
- O perfil campo não vê preços na tela, mas o servidor ainda entregaria os valores a quem pedisse direto na API. Esconder de verdade exige separar os valores em outra tabela.
- O perfil campo não consegue desfazer uma entrada lançada errada: só o dono ou o gerente exclui.
- Última edição vence em conflito de edição; não há fusão campo a campo.
- Não é recomendação de venda nem de preço: os valores são os que você digita.

## Estrutura
```
index.html  css/  js/ (config.js, data.js, app.js)  sw.js  manifest.webmanifest  icons/
supabase/schema.sql   tests/   prints/
```
