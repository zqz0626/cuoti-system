package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.StudentService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 学生写接口（对应 Node server.js 的 POST /api/students 与 PATCH /api/student）。
 * 新增学生：{ name, grade, className?, group? }；修改当前年级：{ name, grade }。
 */
@RestController
public class StudentController {

    private final StudentService students;

    public StudentController(StudentService students) {
        this.students = students;
    }

    @PostMapping("/api/students")
    public ApiResponse<Map<String, Object>> add(@RequestBody(required = false) Map<String, Object> body,
                                                HttpServletRequest request) {
        return ApiResponse.ok(students.addStudent(AuthFilter.ownerId(request), body == null ? Map.of() : body));
    }

    @PatchMapping("/api/student")
    public ApiResponse<Map<String, Object>> update(@RequestBody(required = false) Map<String, Object> body,
                                                   HttpServletRequest request) {
        return ApiResponse.ok(students.updateStudent(AuthFilter.ownerId(request), body == null ? Map.of() : body));
    }
}
