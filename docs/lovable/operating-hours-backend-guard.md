# Aplicação pelo Lovable — bloqueio de pedidos fora do horário

**Este arquivo é uma instrução de alteração para o Lovable, não é uma migration e não deve ser executado diretamente.** Não foi aplicado ao Supabase atual.

## Contrato já implementado no frontend

O painel grava o objeto `operatingHours` dentro da coleção `storeSettings` já existente, em `establishment_data`, sempre filtrando pelo `establishment_id` da loja ativa. O formato é:

```json
{
  "timezone": "America/Sao_Paulo",
  "days": {
    "mon": { "closed": false, "periods": [{ "open": "11:00", "close": "14:00" }, { "open": "18:00", "close": "23:00" }] },
    "tue": { "closed": true, "periods": [] },
    "wed": { "closed": false, "periods": [{ "open": "09:00", "close": "18:00" }] },
    "thu": { "closed": false, "periods": [{ "open": "09:00", "close": "18:00" }] },
    "fri": { "closed": false, "periods": [{ "open": "09:00", "close": "18:00" }] },
    "sat": { "closed": false, "periods": [{ "open": "09:00", "close": "18:00" }] },
    "sun": { "closed": true, "periods": [] }
  }
}
```

Não há configuração criada automaticamente para lojas existentes. A ausência de `operatingHours` preserva o comportamento anterior até que o lojista salve os próprios horários.

## Alteração obrigatória na função `public.place_order(text, jsonb)`

A função atual já localiza o estabelecimento pelo slug, lê o `storeSettings` correspondente e valida o plano. O Lovable deve integrar o bloco abaixo **imediatamente depois** de carregar `cfg` e verificar `accepts`, antes de validar cupom ou inserir pedido. A função completa existente deve ser preservada; não substituir seu restante por este fragmento.

Adicionar às declarações PL/pgSQL da função:

```sql
_hours jsonb;
_day jsonb;
_period jsonb;
_day_key text;
_prev_day_key text;
_local_now timestamp;
_local_time time;
_open_time time;
_close_time time;
_day_index integer;
_is_open boolean := false;
_tz text;
```

Adicionar ao corpo da função:

```sql
-- Sem configuração, manter compatibilidade com lojas que ainda não cadastraram horários.
if cfg ? 'operatingHours' then
  _hours := cfg -> 'operatingHours';
  if jsonb_typeof(_hours) <> 'object'
     or jsonb_typeof(_hours -> 'days') <> 'object' then
    raise exception 'Horário de funcionamento inválido. Entre em contato com a loja.';
  end if;

  _tz := coalesce(_hours ->> 'timezone', 'America/Sao_Paulo');
  if _tz <> 'America/Sao_Paulo' then
    raise exception 'Fuso horário de funcionamento inválido.';
  end if;

  -- Hora obtida no banco, nunca do navegador ou do payload do pedido.
  _local_now := clock_timestamp() at time zone 'America/Sao_Paulo';
  _local_time := _local_now::time;
  _day_index := extract(dow from _local_now)::integer;
  _day_key := (array['sun','mon','tue','wed','thu','fri','sat'])[_day_index + 1];
  _prev_day_key := (array['sun','mon','tue','wed','thu','fri','sat'])
    [((_day_index + 6) % 7) + 1];

  _day := _hours -> 'days' -> _day_key;
  if _day is null or jsonb_typeof(_day) <> 'object'
     or jsonb_typeof(_day -> 'periods') <> 'array'
     or jsonb_typeof(_day -> 'closed') <> 'boolean' then
    raise exception 'Horário de funcionamento inválido. Entre em contato com a loja.';
  end if;

  if (_day ->> 'closed') = 'false' then
    for _period in select value from jsonb_array_elements(_day -> 'periods')
    loop
      if coalesce(_period ->> 'open', '') !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
         or coalesce(_period ->> 'close', '') !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' then
        raise exception 'Período de funcionamento inválido.';
      end if;
      _open_time := (_period ->> 'open')::time;
      _close_time := (_period ->> 'close')::time;
      if _open_time = _close_time then
        raise exception 'Período de funcionamento inválido.';
      elsif _close_time > _open_time
        and _local_time >= _open_time and _local_time < _close_time then
        _is_open := true;
      elsif _close_time < _open_time and _local_time >= _open_time then
        -- Trecho noturno: por exemplo, 22:00 até 02:00.
        _is_open := true;
      end if;
    end loop;
  end if;

  -- Depois da meia-noite, considerar períodos noturnos iniciados no dia anterior.
  if not _is_open then
    _day := _hours -> 'days' -> _prev_day_key;
    if _day is null or jsonb_typeof(_day) <> 'object'
       or jsonb_typeof(_day -> 'periods') <> 'array'
       or jsonb_typeof(_day -> 'closed') <> 'boolean' then
      raise exception 'Horário de funcionamento inválido. Entre em contato com a loja.';
    end if;
    if (_day ->> 'closed') = 'false' then
      for _period in select value from jsonb_array_elements(_day -> 'periods')
      loop
        if coalesce(_period ->> 'open', '') !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
           or coalesce(_period ->> 'close', '') !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' then
          raise exception 'Período de funcionamento inválido.';
        end if;
        _open_time := (_period ->> 'open')::time;
        _close_time := (_period ->> 'close')::time;
        if _close_time < _open_time and _local_time < _close_time then
          _is_open := true;
        end if;
      end loop;
    end if;
  end if;

  if not _is_open then
    raise exception 'No momento, estamos fora do nosso horário de funcionamento. Confira nossos horários e volte durante o período de atendimento. Agradecemos a compreensão!';
  end if;
end if;
```

## Homologação obrigatória no backend

Depois de integrar o bloco à função real e aplicar a alteração pelo fluxo gerenciado do Lovable:

1. Testar chamadas diretas à RPC `place_order` fora do horário para os planos WhatsApp e Administrativo; ambas devem ser rejeitadas antes de qualquer inserção.
2. Testar horário aberto, antes/depois do período, dia fechado, dois períodos e período atravessando meia-noite.
3. Testar que o slug seleciona a configuração do estabelecimento correto e que nenhum horário de outra loja é consultado.
4. Testar que cupom, pedido e histórico não sofrem alteração quando a RPC é rejeitada.
5. Manter as validações existentes de plano, entrega/retirada, valores, produtos e acompanhamento.
6. Só considerar o bloqueio de backend concluído depois de executar esses testes contra o banco real.

A RPC `public_menu` já retorna o JSON completo de `storeSettings`; portanto, não é necessário alterar sua saída para expor os horários. O bloqueio real, porém, depende obrigatoriamente da alteração acima na função `place_order`.
