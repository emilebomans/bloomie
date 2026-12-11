-- Sprint 6: coach chat. chat_messages (from 0001) keeps the conversation;
-- proposed_change holds { proposals: [{ change, check, status, note }] }.
alter table public.chat_messages
  add column tool_calls jsonb not null default '[]'::jsonb,  -- what the coach looked at
  add column usage jsonb;                                    -- tokens, for cost
create index chat_messages_user_time on public.chat_messages (user_id, created_at);
