package com.schoolday.app

import android.os.SystemClock
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

internal class StudyRound(private val questions:List<StudyQuestion>,val required:Int){
    var correct=0
        private set
    val complete get()=correct>=required
    val current get()=questions.getOrNull(correct)
    fun submit(value:Int):Boolean{
        if(complete||current?.answer!=value)return false
        correct++
        return true
    }
}
@Composable internal fun StudyToPlayPreview(){
    var expanded by remember{mutableStateOf(false)}
    var band by remember{mutableIntStateOf(1)}
    var required by remember{mutableIntStateOf(3)}
    var minutes by remember{mutableIntStateOf(30)}
    var round by remember{mutableStateOf<StudyRound?>(null)}
    var revision by remember{mutableIntStateOf(0)}
    var options by remember{mutableStateOf(emptyList<Int>())}
    var feedback by remember{mutableStateOf("")}
    var deadline by remember{mutableStateOf<Long?>(null)}
    var remaining by remember{mutableLongStateOf(0)}
    fun choices(){options=round?.current?.let{(it.answer..(it.answer+3)).shuffled()}?:emptyList()}
    fun reset(){round=null;deadline=null;remaining=0;feedback="";options=emptyList();revision++}
    LaunchedEffect(deadline){
        val end=deadline?:return@LaunchedEffect
        do{remaining=((end-SystemClock.elapsedRealtime()+999)/1000).coerceAtLeast(0);if(remaining>0)delay(1000)}while(remaining>0)
    }
    Card(Modifier.fillMaxWidth()){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            TextButton(onClick={expanded=!expanded}){Text("Study to Play · preview")}
            if(expanded){
                Text("Free offline practice. Does not lock the phone or change device settings.")
                val active=round
                if(deadline!=null){
                    Text(if(remaining>0)"Practice access: "+remaining/60+"m "+remaining%60+"s" else "Practice access expired")
                    OutlinedButton(onClick={reset()}){Text("End practice / reset")}
                }else if(active!=null){
                    key(revision){
                        Text("Correct answers: "+active.correct+"/"+active.required)
                        LinearProgressIndicator(progress={active.correct.toFloat()/active.required},modifier=Modifier.fillMaxWidth())
                        Text(active.current?.prompt.orEmpty(),style=MaterialTheme.typography.titleLarge)
                        options.forEach{value->OutlinedButton(onClick={
                            if(active.submit(value)){feedback="";revision++;if(active.complete){remaining=minutes*60L;deadline=SystemClock.elapsedRealtime()+minutes*60000L}else choices()}else feedback="Try again. Take your time."
                        },modifier=Modifier.fillMaxWidth()){Text(value.toString())}}
                    }
                    if(feedback.isNotEmpty())Text(feedback)
                    TextButton(onClick={reset()}){Text("Exit practice")}
                }else{
                    Text("Age band")
                    StudyBank.bands.forEachIndexed{i,b->Row{RadioButton(selected=band==i,onClick={band=i});Text(b.label,Modifier.padding(top=12.dp))}}
                    Text("Correct answers")
                    StudyBank.required.forEach{n->Row{RadioButton(selected=required==n,onClick={required=n});Text(n.toString(),Modifier.padding(top=12.dp))}}
                    Text("Access duration")
                    StudyBank.minutes.forEach{n->Row{RadioButton(selected=minutes==n,onClick={minutes=n});Text(n.toString()+" minutes",Modifier.padding(top=12.dp))}}
                    Button(onClick={round=StudyRound(StudyBank.bands[band].questions.shuffled().take(required),required);choices();revision++}){Text("Start offline quiz")}
                }
                Text("Emergency calls, messaging and essential functions stay accessible. No points charged.",style=MaterialTheme.typography.bodySmall)
            }
        }
    }
}
