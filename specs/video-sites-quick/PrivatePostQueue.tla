---- MODULE PrivatePostQueue ----
CONSTANT Broken
VARIABLES explicit, valid, state, grant, used, cached, hidden
vars == <<explicit,valid,state,grant,used,cached,hidden>>
Init == /\ explicit \in BOOLEAN /\ valid = TRUE /\ state \in {"job","card","picker"}
        /\ grant = FALSE /\ used = FALSE /\ cached = FALSE /\ hidden = TRUE
Revoke == /\ valid /\ valid' = FALSE /\ grant' = FALSE
          /\ UNCHANGED <<explicit,state,used,cached,hidden>>
Convert == /\ state \in {"job","card","picker"} /\ state' = "queue"
           /\ hidden' = ~(state = "card" /\ Broken = "public")
           /\ grant' = (explicit /\ (valid \/ Broken = "regrant" \/ (state = "picker" /\ Broken = "picker")) /\ Broken # "drop")
           /\ UNCHANGED <<explicit,valid,used,cached>>
Read == /\ state = "queue" /\ state' = "read"
        /\ used' = grant /\ cached' = (explicit /\ Broken = "cache")
        /\ UNCHANGED <<explicit,valid,grant,hidden>>
Spec == Init /\ [][Revoke \/ Convert \/ Read]_vars
Scoped == /\ hidden /\ ~cached /\ (grant => (valid /\ explicit))
          /\ ((state = "queue" /\ explicit /\ valid) => grant)
====
