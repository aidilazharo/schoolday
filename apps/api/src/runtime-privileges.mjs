// Read-only grant diagnostics. Never grant privileges or migrate from an API process.
export async function checkRuntimePrivileges(pool,service){
  const required={
    schema_migrations:['SELECT'],users:['SELECT'],sessions:['SELECT','INSERT','DELETE'],
    challenges:['SELECT','INSERT','UPDATE','DELETE'],limits:['SELECT','INSERT','UPDATE']
  };
  if(service.registrationEnabled)required.users.push('INSERT');
  if(service.messagingEnabled){
    required.conversations=['SELECT','INSERT','UPDATE'];
    required.messages=['SELECT','INSERT'];
  }
  if(service.institutionRoomsEnabled){
    required.institutions=['SELECT'];required.institution_rooms=['SELECT'];
    required.institution_room_members=['SELECT'];required.institution_room_messages=['SELECT','INSERT'];
  }
  if(service.institutionRoomsEnabled){
    const community=await pool.query("SELECT to_regclass('community_admin_votes') IS NOT NULL AS installed");
    if(community.rows[0]?.installed){
      required.institutions.push('INSERT');required.institution_rooms.push('INSERT');required.institution_room_members.push('INSERT');
      required.community_admin_votes=['SELECT','INSERT','DELETE'];
      for(const column of ['role','community_admin_retired']){
        const result=await pool.query("SELECT has_column_privilege(current_user,'institution_room_members',$1,'UPDATE') AS allowed",[column]);
        if(result.rows[0]?.allowed!==true)throw Error('Required community membership column privilege missing');
      }
    }
  }
  if(service.institutionRoomsEnabled){
    const polls=await pool.query("SELECT to_regclass('room_polls') IS NOT NULL AS installed");
    if(polls.rows[0]?.installed){required.room_polls=['SELECT','INSERT'];required.room_poll_votes=['SELECT','INSERT','DELETE']}
  }
  const games=await pool.query("SELECT to_regclass('tic_tac_toe_games') IS NOT NULL AS installed");
  if(games.rows[0]?.installed)required.tic_tac_toe_games=['SELECT','INSERT','UPDATE'];
  // The quiz migration is intentionally optional for legacy installs.
  const quiz=await pool.query("SELECT to_regclass('startup_quiz_attempts') IS NOT NULL AS installed");
  if(quiz.rows[0]?.installed){required.startup_quiz_attempts=['SELECT','INSERT'];required.users.push('UPDATE')}
  for(const [table,privileges] of Object.entries(required)){
    for(const privilege of privileges){
      const result=await pool.query('SELECT has_table_privilege(current_user,$1,$2) AS allowed',[table,privilege]);
      if(result.rows[0]?.allowed!==true)throw Error('Required table privilege missing');
    }
  }
  const sequences=[...(service.messagingEnabled?['messages']:[]),...(service.institutionRoomsEnabled?['institution_room_messages']:[])];
  for(const table of sequences){
    // Resolve the real identity sequence instead of guessing its name.
    const result=await pool.query("SELECT COALESCE(has_sequence_privilege(current_user,pg_get_serial_sequence($1,'seq'),'USAGE'),false) AS allowed",[table]);
    if(result.rows[0]?.allowed!==true)throw Error('Required identity sequence privilege missing');
  }
}
