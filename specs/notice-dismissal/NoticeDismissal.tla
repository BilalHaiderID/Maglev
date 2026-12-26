---- MODULE NoticeDismissal ----
EXTENDS Naturals, Sequences

CONSTANT Design
VARIABLES shown, queue, serial, dragged, accepted, cleared, ranAction
vars == <<shown, queue, serial, dragged, accepted, cleared, ranAction>>

(* All notices have identical text. The serial stands for the identity of this presentation. *)
Init ==
  /\ shown = 0 /\ queue = <<>> /\ serial = 0
  /\ dragged = 0 /\ accepted = FALSE /\ cleared = <<0, 0>>
  /\ ranAction = FALSE

Offer(replace) ==
  /\ serial < 4
  /\ serial' = serial + 1
  /\ shown' = IF shown = 0 \/ replace THEN serial' ELSE shown
  /\ queue' = IF shown = 0 THEN queue
               ELSE IF ~replace THEN Append(queue, serial')
               ELSE IF accepted /\ shown = dragged /\ Design # "requeuesAccepted"
                    THEN queue ELSE <<shown>> \o queue
  /\ UNCHANGED <<dragged, accepted, cleared, ranAction>>

Start ==
  /\ shown # 0 /\ dragged = 0
  /\ dragged' = shown /\ accepted' = FALSE
  /\ UNCHANGED <<shown, queue, serial, cleared, ranAction>>

Release(valid) ==
  /\ dragged # 0 /\ ~accepted
  /\ accepted' = (valid /\ shown = dragged)
  /\ dragged' = IF accepted' THEN dragged ELSE 0
  /\ UNCHANGED <<shown, queue, serial, cleared, ranAction>>

Advance ==
  /\ shown' = IF Len(queue) > 0 THEN Head(queue) ELSE 0
  /\ queue' = IF Len(queue) > 0 THEN Tail(queue) ELSE queue

Expire ==
  /\ shown # 0 /\ Advance
  /\ UNCHANGED <<serial, dragged, accepted, cleared, ranAction>>

Complete ==
  /\ accepted
  /\ IF shown = dragged \/ (Design = "wrongIdentity" /\ shown # 0)
       THEN /\ Advance /\ cleared' = <<dragged, shown>>
            /\ ranAction' = (Design = "firesAction")
       ELSE UNCHANGED <<shown, queue, cleared, ranAction>>
  /\ dragged' = 0 /\ accepted' = FALSE
  /\ UNCHANGED serial

Next ==
  \/ \E b \in BOOLEAN : Offer(b) \/ Release(b)
  \/ Start \/ Expire \/ Complete

Spec == Init /\ [][Next]_vars
OnlyOriginClears == cleared[1] = cleared[2]
DismissIsPassive == ~ranAction
AcceptedStaysOutOfQueue ==
  accepted => \A i \in 1..Len(queue) : queue[i] # dragged
====
