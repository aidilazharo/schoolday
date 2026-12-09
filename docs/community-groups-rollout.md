# Self-join institution chat groups
Apply migration 005 using the migration administrator before allowing self-join. Existing restricted rooms are NOT converted. The new canonical group is created on the first authenticated join from the server's institution catalog. The existing institutionRooms feature gate still applies. Joining does not establish official school affiliation. Community group history is server-readable, not E2EE.
Grant the actual runtime role the following additional privileges (replace schoolday_runtime if needed):
```sql
GRANT INSERT ON public.institutions,public.institution_rooms,public.institution_room_members TO schoolday_runtime;
GRANT UPDATE (role,community_admin_retired) ON public.institution_room_members TO schoolday_runtime;
GRANT SELECT,INSERT,DELETE ON public.community_admin_votes TO schoolday_runtime;
```
The first five distinct members become admins under a per-group transaction lock. A resignation or four distinct current peer-admin votes demotes an admin, resets outstanding votes, and promotes the earliest eligible non-retired member if one exists. The group remains usable when vacancies exist. New joins fill unoccupied admin seats. Admin governance routes: GET/POST /v1/rooms/{roomId}/community, actions resign and removeVote (targetId). Join: POST /v1/rooms/community/join {institutionId}. The existing room messages endpoint handles group-wide chat.
Do not enable public participation for minors until age/guardian safeguards, blocking, reporting, moderation, and privacy review are in place. No nearby discovery or presence tracking of strangers is authorized by group membership. Nearby chat/broadcast and authenticated Wi-Fi/Bluetooth indicators require separate cross-device implementation and tests. Web, iOS and Android expose the member roster and administrator actions; builds and physical-device checks are required.
Acceptance: concurrent joins (exactly five admins), repeat join (idempotent), unauthorized/nonmember access, duplicate removal votes, four distinct current votes, resignation, replacement, inactive restricted rooms, and existing chat message flows. Test all three clients on the real API before store publishing.
