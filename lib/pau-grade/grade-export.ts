// SOP: coaching only, never generate submission text

import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import type { StudentPaper } from "@/lib/papers/student-paper";

export function studentPaperWithPauGrade(student: StudentPaper, snapshot: PauGradeSnapshot): StudentPaper {
  const gradeSections = [
    {
      title: "Pau's grade",
      text: `Total score: ${snapshot.totalPercent}%\n\n${snapshot.reasoning}`,
    },
    ...snapshot.sections.map(
      (row) => ({
        title: `${row.title} — ${row.scorePercent}%`,
        text: row.note,
      }),
    ),
  ];
  return {
    ...student,
    sections: [...gradeSections, ...student.sections],
  };
}