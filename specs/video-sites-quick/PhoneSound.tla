----------------------------- MODULE PhoneSound -----------------------------
\* One automatic sound choice in VideoSiteInfo.build. Whether a group can
\* produce a row stands for the format checks exercised by VideoSiteInfoTest.
CONSTANT AllowUnusable
VARIABLES phonePresent, phoneUsable, originalUsable, selected
vars == <<phonePresent, phoneUsable, originalUsable, selected>>

Init == /\ phonePresent \in BOOLEAN
        /\ phoneUsable \in BOOLEAN
        /\ (phoneUsable => phonePresent)
        /\ originalUsable \in BOOLEAN
        /\ selected = "pending"

Choose == /\ selected = "pending"
          /\ selected' = IF phonePresent /\ (phoneUsable \/ AllowUnusable)
                          THEN "phone" ELSE "original"
          /\ UNCHANGED <<phonePresent, phoneUsable, originalUsable>>

Spec == Init /\ [][Choose]_vars
KeepUsable == (selected # "pending" /\ originalUsable /\ ~phoneUsable) => selected = "original"
PreferUsablePhone == (selected # "pending" /\ phoneUsable) => selected = "phone"
=============================================================================
