const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const wins=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
export function ticMove(board,turn,index){
 if(!['X','O'].includes(turn)||!Number.isInteger(index)||index<0||index>8||board[index]!=='-')return null;
 const cells=board.split('');cells[index]=turn;
 return {board:cells.join(''),result:wins.some(line=>line.every(i=>cells[i]===turn))?turn:cells.includes('-')?null:'draw',turn:turn==='X'?'O':'X'};
}
export async function activityBalance(db,id){
 const {rows:[available]}=await db.query("SELECT to_regclass('tic_tac_toe_games') IS NOT NULL AS games,to_regclass('startup_quiz_attempts') IS NOT NULL AS quiz");
 const quiz=available.quiz?'(SELECT COALESCE(SUM(delta),0) FROM startup_quiz_attempts WHERE user_id=$1)':'0';
 const game=available.games?"(SELECT COALESCE(SUM(CASE WHEN result='draw' THEN 0 WHEN (result='X' AND player_x=$1) OR (result='O' AND player_o=$1) THEN 1 ELSE -1 END),0) FROM tic_tac_toe_games WHERE result IS NOT NULL AND (player_x=$1 OR player_o=$1))":"0";
 const welcome=available.games?"(SELECT welcome_points FROM users WHERE id=$1)":"0";
 const {rows:[r]}=await db.query('SELECT '+welcome+' + '+quiz+' + '+game+' AS total',available.games||available.quiz?[id]:[]);
 return Number(r.total);
}
const view=(r,id)=>({id:r.id,board:r.board.split('').map(c=>c==='-'?'':c),turn:r.turn,result:r.result,revision:r.revision,ready:!!r.player_o,mark:r.player_x===id?'X':'O'});
export async function activityRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock}){
 const id=user.id;
 if(path==='/v1/auth/activity-points'){
   if(req.method!=='GET')fail(405,'Method not allowed');
   await rate('activity:balance:'+id,360);
   return send(res,200,{balance:await activityBalance(pool,id)});
 }
 const root='/v1/auth/games/tic';
 const installed=await one(pool,"SELECT to_regclass('tic_tac_toe_games') AS name",[]);
 if(!installed?.name)fail(503,'Tic-tac-toe is not available until the database is updated.');
 if(path===root+'/list'&&req.method==='GET'){
   await rate('tic:list:'+id,1200);
   const rows=(await pool.query('SELECT * FROM tic_tac_toe_games WHERE player_x=$1 OR player_o=$1 ORDER BY updated DESC,id LIMIT 30',[id])).rows;
   return send(res,200,{games:rows.map(r=>view(r,id)),balance:await activityBalance(pool,id)});
 }
 const match=new RegExp('^'+root+'/([0-9a-f-]{36})$').exec(path);
 if(match&&uuid.test(match[1])&&req.method==='GET'){
   await rate('tic:read:'+id,1200);
   const r=await one(pool,'SELECT * FROM tic_tac_toe_games WHERE id=$1 AND (player_x=$2 OR player_o=$2)',[match[1],id]);
   if(!r)fail(404,'Game unavailable');
   return send(res,200,{game:view(r,id),balance:await activityBalance(pool,id)});
 }
 if(req.method!=='POST'||![root+'/create',root+'/join',root+'/move'].includes(path))fail(404,'Game action unavailable');
 const b=await body(req);
 if(typeof b.id!=='string'||!uuid.test(b.id))fail(400,'Invalid game code');
 await rate('tic:write:'+id,300);
 const r=await transaction(async db=>{
   if(path===root+'/create'){
     await db.query('INSERT INTO tic_tac_toe_games(id,player_x,created,updated) VALUES($1,$2,$3,$3) ON CONFLICT(id) DO NOTHING',[b.id,id,clock()]);
   }
   const game=await one(db,'SELECT * FROM tic_tac_toe_games WHERE id=$1 FOR UPDATE',[b.id]);
   if(!game)fail(404,'Game unavailable');
   if(path===root+'/join'){
     if(game.player_x===id)fail(400,'Share this code with a different registered player.');
     if(game.player_o===id)return game;
     if(game.player_o||game.result)fail(409,'Game is full or completed');
     return one(db,'UPDATE tic_tac_toe_games SET player_o=$2,updated=$3 WHERE id=$1 RETURNING *',[b.id,id,clock()]);
   }
   if(game.player_x!==id&&game.player_o!==id)fail(404,'Game unavailable');
   if(path===root+'/create'){
     if(game.player_x!==id)fail(409,'Game code already used');
     return game;
   }
   if(!game.player_o||game.result)fail(409,'Game is waiting or already completed');
   const mark=game.player_x===id?'X':'O';
   if(b.revision!==game.revision||game.turn!==mark)fail(409,'Refresh the game before moving');
   const next=ticMove(game.board,mark,b.index);
   if(!next)fail(400,'Choose an empty square');
   return one(db,'UPDATE tic_tac_toe_games SET board=$2,turn=$3,result=$4,revision=revision+1,updated=$5 WHERE id=$1 RETURNING *',[b.id,next.board,next.turn,next.result,clock()]);
 });
 return send(res,200,{game:view(r,id),balance:await activityBalance(pool,id)});
}
