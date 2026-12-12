# Native navigation and accessibility (SD-048 / SD-049)

Presentation-only changes: Android system Back returns to the relevant menu, notifications return to Profile, selected group state is announced, search has a persistent label and clear action, module headings are announced, and chat action targets are at least 48 dp. iOS provides named search/clear/composer controls, selected room and tab traits, two-line tab titles and 44 pt chat controls. Existing service, role, membership and purchase gates are unchanged.

Acceptance checklist (not yet executed): on signed or debug builds, test system Back and room Back, search/clear/join, menu state, notifications back to profile, selected-room announcements with TalkBack/VoiceOver, 320–430 pt/dp phone layouts, tablet split view, large text, keyboard open and disabled controls. Confirm no capability or permissions regression. Build/unit-test CI alone does not establish physical-device accessibility acceptance.
