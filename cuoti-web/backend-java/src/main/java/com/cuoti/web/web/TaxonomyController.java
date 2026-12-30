package com.cuoti.web.web;

import com.cuoti.web.security.AuthFilter;
import com.cuoti.web.service.TaxonomyService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/** GET /api/taxonomy：年级、专题、知识点、错因、难度、状态与 AI 启用状态。 */
@RestController
public class TaxonomyController {

    private final TaxonomyService taxonomy;

    public TaxonomyController(TaxonomyService taxonomy) {
        this.taxonomy = taxonomy;
    }

    @GetMapping("/api/taxonomy")
    public ApiResponse<Map<String, Object>> get(HttpServletRequest request) {
        return ApiResponse.ok(taxonomy.data(AuthFilter.ownerId(request)));
    }
}
