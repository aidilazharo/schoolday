// Generated from shared/study-to-play/quiz.json; do not edit.
package com.schoolday.app

internal data class StudyQuestion(val id:String,val prompt:String,val answer:Int)
internal data class StudyBand(val label:String,val questions:List<StudyQuestion>)
internal object StudyBank {
    val required = listOf(1, 3, 5, 10)
    val minutes = listOf(15, 30, 60, 120)
    val bands = listOf(
        StudyBand("Ages 5–6", listOf(
            StudyQuestion("e0", "1 + 1 = ?", 2),
            StudyQuestion("e1", "2 + 1 = ?", 3),
            StudyQuestion("e2", "3 + 1 = ?", 4),
            StudyQuestion("e3", "4 + 1 = ?", 5),
            StudyQuestion("e4", "5 + 1 = ?", 6),
            StudyQuestion("e5", "6 + 1 = ?", 7),
            StudyQuestion("e6", "1 + 2 = ?", 3),
            StudyQuestion("e7", "2 + 2 = ?", 4),
            StudyQuestion("e8", "3 + 2 = ?", 5),
            StudyQuestion("e9", "4 + 2 = ?", 6),
            StudyQuestion("e10", "5 + 2 = ?", 7),
            StudyQuestion("e11", "6 + 2 = ?", 8)
        )),
        StudyBand("Ages 7–12", listOf(
            StudyQuestion("p0", "2 × 2 = ?", 4),
            StudyQuestion("p1", "3 × 3 = ?", 9),
            StudyQuestion("p2", "4 × 4 = ?", 16),
            StudyQuestion("p3", "5 × 5 = ?", 25),
            StudyQuestion("p4", "6 × 6 = ?", 36),
            StudyQuestion("p5", "7 × 2 = ?", 14),
            StudyQuestion("p6", "8 × 3 = ?", 24),
            StudyQuestion("p7", "9 × 4 = ?", 36),
            StudyQuestion("p8", "10 × 5 = ?", 50),
            StudyQuestion("p9", "11 × 6 = ?", 66),
            StudyQuestion("p10", "12 × 2 = ?", 24),
            StudyQuestion("p11", "13 × 3 = ?", 39)
        )),
        StudyBand("Ages 13–17", listOf(
            StudyQuestion("s0", "2x + 3 = 7. Find x.", 2),
            StudyQuestion("s1", "3x + 4 = 13. Find x.", 3),
            StudyQuestion("s2", "4x + 5 = 21. Find x.", 4),
            StudyQuestion("s3", "5x + 6 = 31. Find x.", 5),
            StudyQuestion("s4", "2x + 7 = 19. Find x.", 6),
            StudyQuestion("s5", "3x + 8 = 29. Find x.", 7),
            StudyQuestion("s6", "4x + 9 = 41. Find x.", 8),
            StudyQuestion("s7", "5x + 10 = 55. Find x.", 9),
            StudyQuestion("s8", "2x + 11 = 31. Find x.", 10),
            StudyQuestion("s9", "3x + 12 = 45. Find x.", 11),
            StudyQuestion("s10", "4x + 13 = 61. Find x.", 12),
            StudyQuestion("s11", "5x + 14 = 79. Find x.", 13)
        ))
    )
}
