-------------------------- MODULE TabThumbnails --------------------------
CONSTANT DESIGN
VARIABLES step, current, allowed, pixels
vars == <<step, current, allowed, pixels>>
Init == /\ step = "idle" /\ current = TRUE /\ allowed \in BOOLEAN /\ pixels = "none"
Request == /\ step = "idle" /\ step' = "inspect" /\ UNCHANGED <<current, allowed, pixels>>
Inspect == /\ step = "inspect" /\ step' = IF allowed \/ DESIGN = "unchecked" THEN "ready" ELSE "end"
           /\ UNCHANGED <<current, allowed, pixels>>
Draw == /\ step = "ready" /\ step' = "drawn"
        /\ pixels' = IF current \/ DESIGN = "late" THEN "pending" ELSE "none"
        /\ UNCHANGED <<current, allowed>>
Publish == /\ step = "drawn" /\ step' = "end"
           /\ pixels' = IF current /\ pixels = "pending" THEN "visible" ELSE "none"
           /\ UNCHANGED <<current, allowed>>
Invalidate == /\ current /\ current' = FALSE
              /\ pixels' = IF DESIGN = "retained" THEN pixels ELSE "none"
              /\ UNCHANGED <<step, allowed>>
Next == Request \/ Inspect \/ Draw \/ Publish \/ Invalidate \/ (step = "end" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
CheckedBeforeDrawing == pixels # "none" => allowed
OnlyCurrent == pixels # "none" => current
=============================================================================
