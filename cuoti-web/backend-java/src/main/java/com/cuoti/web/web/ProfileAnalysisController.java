package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.ProfileAnalysisService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 学生画像历史接口（对应 Node server.js 的 /api/students/profile-analyses）。
 * GET ?student= 列表；POST 新增；PATCH 更新内容/名称；DELETE ?id= 删除。
 */
@RestController
public class ProfileAnalysisController {

    private final ProfileAnalysisService profiles;

    public ProfileAnalysisController(ProfileAnalysisService profiles) {
        this.profiles = profiles;
    }

    @GetMapping("/api/students/profile-analyses")
    public ApiResponse<List<Map<String, Object>>> list(@RequestParam(value = "student", required = false) String student,
                                                       HttpServletRequest request) {
        return ApiResponse.ok(profiles.list(AuthFilter.ownerId(request), student == null ? "" : student));
    }

    @PostMapping("/api/students/profile-analyses")
    public ApiResponse<Map<String, Object>> save(@RequestBody(required = false) Map<String, Object> body,
                                                 HttpServletRequest request) {
        return ApiResponse.ok(profiles.save(AuthFilter.ownerId(request), body == null ? Map.of() : body));
    }

    @PatchMapping("/api/students/profile-analyses")
    public ApiResponse<Map<String, Object>> update(@RequestBody(required = false) Map<String, Object> body,
                                                   HttpServletRequest request) {
        return ApiResponse.ok(profiles.update(AuthFilter.ownerId(request), body == null ? Map.of() : body));
    }

    @DeleteMapping("/api/students/profile-analyses")
    public ApiResponse<Map<String, Object>> delete(@RequestParam(value = "id", required = false) String id,
                                                   HttpServletRequest request) {
        return ApiResponse.ok(profiles.delete(AuthFilter.ownerId(request), id == null ? "" : id));
    }
}
