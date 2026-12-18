-- Fatima prefers "strike" to "warning" for the first late cancellation each month (sounds less serious).
CREATE OR REPLACE FUNCTION public._add_late_cancel(p_member uuid, p_booking uuid, p_class text, p_at timestamp with time zone)
 RETURNS strikes
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_before int; v_free int; v_pen int; st strikes; v_when text;
begin
  select count(*) into v_before from strikes
   where member_id = p_member and kind = 'late_cancel' and removed_at is null
     and date_trunc('month', created_at at time zone 'Europe/London') = date_trunc('month', now() at time zone 'Europe/London');
  select late_cancel_free_per_month, late_cancel_credit_penalty into v_free, v_pen from settings;
  if v_before < v_free then v_pen := 0; end if;
  insert into strikes (member_id, booking_id, class_name, class_at, penalty, kind)
  values (p_member, p_booking, p_class, p_at, v_pen, 'late_cancel') returning * into st;
  if v_pen > 0 then
    update profiles set pending_penalty = pending_penalty + v_pen where id = p_member;
  end if;
  v_when := to_char(p_at at time zone 'Europe/London', 'Dy DD Mon');
  perform _notify(p_member, 'Late cancellation',
    'You cancelled ' || p_class || ' on ' || v_when || ' less than 24 hours before it started, so the credit for that class has been used' ||
    case when v_pen > 0
      then ', and as it''s not your first late cancellation this month, ' || v_pen ||
           case when v_pen = 1 then ' credit' else ' credits' end || ' will come off next month.'
      else '. This is your strike for this month. Any further late cancellations this month will take a credit off next month.'
    end);
  return st;
end $function$

;
