import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { getClaudeSkills, loadClaudeSkill } from '../src/tools/claude-skills';
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'fs';
import { join } from 'path';

describe('Claude Skills', () => {
  const testSkillsDir = './test-skills';
  
  beforeAll(() => {
    // 创建测试技能文件
    if (!existsSync(testSkillsDir)) {
      mkdirSync(testSkillsDir, { recursive: true });
    }
    
    // 创建测试技能
    writeFileSync(join(testSkillsDir, 'SKILL.md'), `---
name: test-skill
description: A test skill for unit testing
version: 1.0.0
parameters:
  input:
    type: string
    description: Test input
---

# Test Skill

This is a test skill for unit testing.

## Usage

Use this skill for testing purposes.
`);
    
    // 创建子目录技能
    const subDir = join(testSkillsDir, 'advanced');
    mkdirSync(subDir, { recursive: true });
    
    writeFileSync(join(subDir, 'SKILL.md'), `---
name: advanced-skill
description: An advanced test skill
---

# Advanced Skill

This is an advanced test skill.
`);
  });
  
  afterAll(() => {
    // 清理测试文件
    if (existsSync(testSkillsDir)) {
      rmSync(testSkillsDir, { recursive: true, force: true });
    }
  });
  
  it('should load skills from directory', async () => {
    const skills = await getClaudeSkills({
      skillsPath: testSkillsDir,
      recursive: true
    });
    
    expect(skills).toHaveLength(2);
    expect(skills[0].name).toBe('claude_skill__test-skill');
    expect(skills[0].description).toBe('A test skill for unit testing');
    expect(skills[1].name).toBe('claude_skill__advanced-skill');
  });
  
  it('should filter skills with include option', async () => {
    const skills = await getClaudeSkills({
      skillsPath: testSkillsDir,
      recursive: true,
      include: ['test-skill']
    });
    
    expect(skills).toHaveLength(1);
    expect(skills[0].name).toBe('claude_skill__test-skill');
  });
  
  it('should filter skills with exclude option', async () => {
    const skills = await getClaudeSkills({
      skillsPath: testSkillsDir,
      recursive: true,
      exclude: ['advanced-skill']
    });
    
    expect(skills).toHaveLength(1);
    expect(skills[0].name).toBe('claude_skill__test-skill');
  });
  
  it('should load single skill file', async () => {
    const skill = await loadClaudeSkill(join(testSkillsDir, 'SKILL.md'));
    
    expect(skill.name).toBe('claude_skill__test-skill');
    expect(skill.description).toBe('A test skill for unit testing');
    expect(skill.input_schema.properties).toHaveProperty('input');
  });
  
  it('should execute skill and return activation result', async () => {
    const skill = await loadClaudeSkill(join(testSkillsDir, 'SKILL.md'));
    
    const result = await skill.exec({ input: 'test input' }, {} as any);
    
    expect(result).toEqual({
      skill_activated: 'test-skill',
      skill_description: 'A test skill for unit testing',
      parameters: { input: 'test input' },
      message: 'Skill "test-skill" has been activated with the provided parameters.'
    });
  });
  
  it('should generate correct tool descriptor', async () => {
    const skill = await loadClaudeSkill(join(testSkillsDir, 'SKILL.md'));
    
    const descriptor = skill.toDescriptor();
    
    expect(descriptor.source).toBe('registered');
    expect(descriptor.name).toBe('claude_skill__test-skill');
    expect(descriptor.metadata?.skillName).toBe('test-skill');
  });
  
  it('should handle non-existent directory gracefully', async () => {
    const skills = await getClaudeSkills({
      skillsPath: './non-existent-dir'
    });
    
    expect(skills).toHaveLength(0);
  });
  
  it('should throw error for non-existent skill file', async () => {
    await expect(loadClaudeSkill('./non-existent-skill.md')).rejects.toThrow('Skill file not found');
  });
});
