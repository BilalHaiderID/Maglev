---- MODULE CompletedPrivateOptions ----
EXTENDS Naturals
VARIABLES pending, revoked, expired, delivered
vars == <<pending, revoked, expired, delivered>>
Init == /\ pending = TRUE /\ revoked = FALSE /\ expired = FALSE /\ delivered = 0
Revoke == /\ ~revoked /\ revoked' = TRUE /\ UNCHANGED <<pending, expired, delivered>>
Expire == /\ ~expired /\ expired' = TRUE /\ UNCHANGED <<pending, revoked, delivered>>
Take(private, same) ==
  /\ pending
  /\ pending' = FALSE
  /\ delivered' = IF private /\ same /\ ~revoked /\ ~expired THEN delivered + 1 ELSE delivered
  /\ UNCHANGED <<revoked, expired>>
Stop == UNCHANGED vars
Next == Revoke \/ Expire \/ (\E private, same \in BOOLEAN : Take(private, same)) \/ Stop
Spec == Init /\ [][Next]_vars
Once == delivered \in 0..1
Scope == [][(delivered' > delivered) => (~revoked /\ ~expired /\ pending)]_vars
====
