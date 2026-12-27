------------------------ MODULE QueueCleanupDurable ------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES queue, owed, alive, grant, deleted, notice
vars == <<queue, owed, alive, grant, deleted, notice>>
Init == /\ queue = "running" /\ owed = FALSE /\ alive = TRUE
        /\ grant = TRUE /\ deleted = FALSE /\ notice = FALSE
End == /\ alive /\ queue = "running" /\ queue' = "ended"
       /\ owed' = TRUE /\ UNCHANGED <<alive, grant, deleted, notice>>
Fail == /\ alive /\ owed /\ notice' = TRUE
        /\ owed' = IF Broken = "forget" THEN FALSE ELSE owed
        /\ UNCHANGED <<queue, alive, grant, deleted>>
Undo == /\ alive /\ queue = "ended" /\ ~deleted /\ queue' = "undoing"
        /\ owed' = (Broken # "admit")
        /\ UNCHANGED <<alive, grant, deleted, notice>>
Finish == /\ alive /\ queue = "undoing" /\ queue' = "undone"
          /\ UNCHANGED <<owed, alive, grant, deleted, notice>>
Complete == /\ alive /\ owed /\ queue # "undoing"
            /\ (queue # "undone" \/ Broken # "undone")
            /\ owed' = FALSE /\ grant' = FALSE
            /\ UNCHANGED <<queue, alive, deleted, notice>>
Kill == /\ alive /\ alive' = FALSE /\ UNCHANGED <<queue, owed, grant, deleted, notice>>
Restart == /\ ~alive /\ alive' = TRUE
           /\ IF queue = "undone" /\ owed /\ Broken # "skip"
                 THEN /\ owed' = FALSE /\ grant' = FALSE
                 ELSE UNCHANGED <<owed, grant>>
           /\ UNCHANGED <<queue, deleted, notice>>
RestartBlocked == /\ ~alive /\ queue = "undone" /\ owed /\ alive' = TRUE
                  /\ UNCHANGED <<queue, owed, grant, deleted, notice>>
Dismiss == /\ alive /\ queue = "ended" /\ (~owed \/ Broken = "discard")
           /\ deleted' = TRUE /\ UNCHANGED <<queue, owed, alive, grant, notice>>
Next == End \/ Finish \/ Undo \/ Fail \/ Complete \/ Kill \/ Restart \/ RestartBlocked \/ Dismiss
Spec == Init /\ [][Next]_vars
NoLostCleanup == (queue \in {"ended", "undone"} /\ grant) => owed
NoPrematureDismiss == deleted => ~owed
UndoRecordsDebt == queue = "undoing" => owed
RestartRecovers == [][Restart /\ queue = "undone" => ~owed']_vars
UndoKeepsRecovery == (alive /\ queue = "undone" /\ owed) => ENABLED Complete
=============================================================================
