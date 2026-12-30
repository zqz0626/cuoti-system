package com.cuoti.web.service;

import com.cuoti.web.config.MongoService;
import com.cuoti.web.web.ApiException;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import com.mongodb.client.model.Updates;
import org.bson.Document;
import org.springframework.stereotype.Service;

import java.util.Date;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 学生写操作（Node lib/mongo-store.js 的 mongoAddStudent / mongoUpdateStudent）。
 * 与 Node 一致：仅 Mongo 模式；学生 _id = ownerId:姓名；新增会校验同 owner 下姓名唯一。
 */
@Service
public class StudentService {

    private final MongoService mongo;

    public StudentService(MongoService mongo) {
        this.mongo = mongo;
    }

    public Map<String, Object> addStudent(String ownerId, Map<String, Object> input) {
        Map<String, Object> body = input == null ? Map.of() : input;
        String name = Values.trimmed(body.get("name"));
        String grade = Values.trimmed(body.get("grade"));
        if (name.isEmpty() || grade.isEmpty()) throw new ApiException(400, "缺少学生姓名或年级");
        MongoCollection<Document> students = mongo.collection("students");
        if (students.find(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("name", name))).first() != null) {
            throw new ApiException(409, "学生「" + name + "」已经存在");
        }
        Map<String, Object> student = new LinkedHashMap<>();
        student.put("name", name);
        student.put("grade", grade);
        student.put("class_name", Values.trimmed(body.get("className")));
        student.put("group", Values.trimmed(body.get("group")));
        student.put("created_at", BsonValues.nowIso());
        String id = ownerId + ":" + name;
        Document doc = new Document("_id", id).append("ownerId", ownerId);
        doc.putAll(BsonValues.toDocument(student));
        students.insertOne(doc);
        Map<String, Object> out = new LinkedHashMap<>(student);
        out.put("id", id);
        return out;
    }

    public Map<String, Object> updateStudent(String ownerId, Map<String, Object> input) {
        Map<String, Object> body = input == null ? Map.of() : input;
        String name = Values.trimmed(body.get("name"));
        String grade = Values.trimmed(body.get("grade"));
        if (name.isEmpty() || grade.isEmpty()) throw new ApiException(400, "缺少学生姓名或新年级");
        MongoCollection<Document> students = mongo.collection("students");
        Document student = students.find(Filters.and(Filters.eq("ownerId", ownerId), Filters.eq("name", name))).first();
        if (student == null) throw new ApiException(404, "找不到这个学生");
        students.updateOne(
                Filters.and(Filters.eq("_id", student.get("_id")), Filters.eq("ownerId", ownerId)),
                Updates.combine(Updates.set("grade", grade), Updates.set("updatedAt", new Date())));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("name", name);
        out.put("grade", grade);
        return out;
    }
}
