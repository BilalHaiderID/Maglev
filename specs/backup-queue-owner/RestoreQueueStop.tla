---- MODULE RestoreQueueStop ----
EXTENDS Naturals

CONSTANT CheckStop

VARIABLES stopped, admitted, dispatched, stopBoundary

vars == <<stopped, admitted, dispatched, stopBoundary>>

Init == /\ stopped = FALSE
        /\ admitted = 0
        /\ dispatched = 0
        /\ stopBoundary = 0

Admit == /\ admitted < 2
         /\ admitted = dispatched
         /\ ~CheckStop \/ ~stopped
         /\ admitted' = admitted + 1
         /\ UNCHANGED <<stopped, dispatched, stopBoundary>>

Dispatch == /\ dispatched < admitted
            /\ dispatched' = dispatched + 1
            /\ UNCHANGED <<stopped, admitted, stopBoundary>>

Stop == /\ ~stopped
        /\ stopped' = TRUE
        /\ stopBoundary' = admitted
        /\ UNCHANGED <<admitted, dispatched>>

Next == Admit \/ Dispatch \/ Stop
Spec == Init /\ [][Next]_vars

NoAdmissionAfterStop == stopped => admitted = stopBoundary
====
