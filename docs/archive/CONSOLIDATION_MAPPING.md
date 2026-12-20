# Proposed Practice Consolidation Mapping

Audited all **295** existing practices in PostgreSQL. **No database changes have been applied yet** — please review this mapping before I run the migration.

## Summary

| Metric | Count |
|---|---:|
| Existing practices audited | 295 |
| Proposed canonical practices | **64** |
| Multi-practice consolidations | **23** |
| Standalone kept / renamed practices | **41** |
| Proposed removals (non-software / evergreen basics / noise) | **164** |

> [!NOTE]
> Every merged practice preserves all underlying observations, practitioner attributions, publication dates, and original source links. All previous slugs are stored in `practice_slug_redirects` for permanent 301 redirects.

## 1. Multi-Practice Consolidations (23 groups)

| Canonical practice | Disciplines | Combined obs | Merged existing practices |
|---|---|---:|---|
| **Run coding agents in parallel** | engineering | 16 | • Running AI coding agents in parallel using Git worktrees<br>• Using Git worktrees for branch isolation<br>• Managing parallel workflows with Git worktrees<br>• Fast task startup using worktrees<br>• Using Git worktree for worker isolation |
| **Generate evals from traces and codebase context** | engineering, product | 9 | • Generating starter evaluation cases from CLAUDE.md<br>• Automatically clustering signal events from agent traces<br>• Building AI Evaluation Criteria<br>• Building evaluation datasets from clustered traces<br>• Designing eval datasets with User Input Grid<br>• Error Detection in Agent Traces Using Reinforcement Learning<br>• Evaluating AI Responses with Live Judges<br>• Using GitHub Copilot Evals to evaluate skills |
| **Review pull requests with AI** | engineering | 9 | • Reviewing pull requests with AI agents<br>• Automating daily pull request summaries<br>• Conducting security and architecture code reviews |
| **Audit and maintain design systems with AI** | design, engineering | 7 | • Auditing Design System Documentation for AI-Readiness<br>• Auditing Figma designs against a design system<br>• Design System Quality Assessment<br>• Exploring alternative workflows for design systems<br>• Integrating AI into Design Systems Workflows<br>• Integrating AI with Design Systems for Consistent Product Development<br>• Using AI to set up design context kit |
| **Triage customer feedback** | product, engineering | 7 | • Automated product review monitoring<br>• Triage customer feedback using n8n and TypeSafe AI<br>• Automating customer feedback analysis<br>• Collecting customer feedback via WhatsApp<br>• Identifying user frustrations through conversation analysis |
| **Automate front-end and visual QA** | engineering, design | 7 | • Automating Front-End Quality Assurance Testing with AI Agents<br>• Visual Quality Assurance Automation with Pursr<br>• Collaborative Browser Agent Testing<br>• Running automated smoke tests for cart functionality<br>• Visual verification of web outputs |
| **Maintain agent skills and local context stores** | engineering | 7 | • Linting SKILL.md agent skills<br>• Using a local knowledge store for coding agents<br>• Automated Documentation of Coding Conversations<br>• Developing a plugin for context steering<br>• Recording Screen and Audio for AI Context |
| **Extract design tokens** | design, engineering | 7 | • Extracting design tokens from Figma Make files<br>• Automatic Design Token Synchronisation<br>• Extracting design systems from websites |
| **Synthesise customer research with AI** | product, design | 6 | • AI-Driven Research Summary Drafting<br>• Assessing and Prioritising Opportunity Space<br>• Conducting customer interviews for outcomes<br>• Conducting User Interviews with AI Agents<br>• Consolidating interview transcripts<br>• Synthesising Research Findings for AI Design Input |
| **Generate production code from Figma designs** | design, engineering | 6 | • Design UI screens from chat requests<br>• Extracting source code from Figma Make files<br>• Generate React components from Figma<br>• Integrating code with Figma<br>• Transforming Figma designs into websites |
| **Integrate task trackers with coding agents** | engineering, product | 6 | • Implementing Push Notifications for Coding Agents<br>• Integrating task systems with AI agents<br>• Designing Feedback Mechanisms for Coding Agents<br>• Running real tickets daily for regression testing |
| **Automate code cleanup** | engineering | 5 | • Using Persistent Mode for code cleanup<br>• Incremental Refactoring Using Strangler Pattern<br>• On-demand codebase audit<br>• Using AI Agents for Code Optimisation |
| **Prototype with production components** | product, design, engineering | 4 | • Accelerated Prototyping with UI Components<br>• Building AI Prototypes for Product Management<br>• Prototyping AI-Powered Experiences<br>• Using Pots for Prototype Development |
| **Automate competitive research** | product, design | 4 | • Building a Custom Research Agent<br>• Conducting competitor research with Pots<br>• Demand Testing for Product Ideas<br>• Designing and running assumption tests |
| **Embed product UI in AI assistants** | product, design, engineering | 4 | • Embedding Product User Interfaces into AI Assistants<br>• Creating AI Assistant Product Cards |
| **Audit designs and apps for accessibility** | design, engineering | 3 | • Annotating design files for accessibility using GitHub's Annotation Toolkit<br>• Auditing web applications for keyboard accessibility<br>• Using live region announcements for LLM responses |
| **Automate security scanning** | engineering | 3 | • Automatically detecting prompt templates<br>• Configuring repository security settings with gh secure<br>• Using GitHub Actions for CodeQL analysis |
| **Build software factories** | engineering | 3 | • Building Software Factories with Copilot SDK<br>• Executing Structured Workflows in Claude Code<br>• Using AI for Autonomous Feature Development |
| **Generate tests with AI** | engineering | 3 | • Creating a cross-browser testing checklist<br>• Generating Pest feature tests<br>• Testing AI Models Against Engineering Tasks |
| **Create product videos from changelogs** | product, design | 3 | • Creating product videos from changelogs<br>• Utilising templates for video asset recreation |
| **Use eval rubrics in PRDs** | product, engineering | 3 | • Using eval rubrics in PRDs<br>• Creating a Personalization Rubric for AI Interactions |
| **Use deterministic simulation testing** | engineering | 2 | • Deterministic simulation testing for distributed systems<br>• Using formal models for code verification |
| **Ensure safe database migrations** | engineering | 2 | • Ensuring safe database migrations<br>• Implementing staged rollouts with feature flags |

## 2. Kept Standalone Practices (41)

| Canonical practice | Disciplines | Obs | Previous name |
|---|---|---:|---|
| **Prototype live in meetings** | product, design, engineering | 2 | Real-Time Prototype Development in Meetings |
| **Automating customer feedback requests** | product, engineering | 1 | Automating customer feedback requests |
| **Automating customer feedback responses** | product | 1 | Automating customer feedback responses |
| **Automating GitHub Repository Maintenance** | engineering | 1 | Automating GitHub Repository Maintenance |
| **Automating Production Deployments** | engineering | 1 | Automating Production Deployments |
| **Building a Custom Continuous Integration System** | engineering | 1 | Building a Custom Continuous Integration System |
| **Connecting devices for debugging** | engineering | 1 | Connecting devices for debugging |
| **Creating a brand profile through interviews** | design | 1 | Creating a brand profile through interviews |
| **Creating a KPI tree from a product** | product | 1 | Creating a KPI tree from a product |
| **Creating custom agents and commands in mini-coder** | engineering | 1 | Creating custom agents and commands in mini-coder |
| **Designing multi-agent systems in a browser** | engineering | 1 | Designing multi-agent systems in a browser |
| **Design product catalogs for scanning** | design | 1 | Design product catalogs for scanning |
| **Design scalable sync workflows** | engineering | 1 | Design scalable sync workflows |
| **Developing a Programming Language for AI Agents** | engineering | 1 | Developing a Programming Language for AI Agents |
| **Documenting fixes for future reference** | engineering | 1 | Documenting fixes for future reference |
| **Enhancing Continuous Integration Systems with Agents** | engineering | 1 | Enhancing Continuous Integration Systems with Agents |
| **Establishing AI Cost and Quality Metrics** | engineering | 1 | Establishing AI Cost and Quality Metrics |
| **Establishing a UI Change Review Process** | design, engineering | 1 | Establishing a UI Change Review Process |
| **Excluding unapproved material from search results** | engineering | 1 | Excluding unapproved material from search results |
| **Extracting logs and stack traces** | engineering | 1 | Extracting logs and stack traces |
| **Generate workflows from OpenAPI specs** | engineering | 1 | Generate workflows from OpenAPI specs |
| **Generating essays using a synthetic personality model** | product, engineering | 1 | Generating essays using a synthetic personality model |
| **Generate PRDs from brief requirements** | product | 1 | Generating PRDs from One-Line Requirements |
| **Live code editing with instant preview** | engineering | 1 | Live code editing with instant preview |
| **Live debugging on real devices** | engineering | 1 | Live debugging on real devices |
| **Managing LLM Context with Pluqqy** | engineering | 1 | Managing LLM Context with Pluqqy |
| **Managing remote coding agents with Superset** | engineering | 1 | Managing remote coding agents with Superset |
| **Mapping the Discovery Path** | product | 1 | Mapping the Discovery Path |
| **Non-engineers contributing to production code** | product, design, engineering | 1 | Non-engineers contributing to codebase |
| **Public Coding Sessions for Collaboration** | engineering | 1 | Public Coding Sessions for Collaboration |
| **Rescoping AI Feature Releases** | product, engineering | 1 | Rescoping AI Feature Releases |
| **Running AI models in the browser** | engineering | 1 | Running AI models in the browser |
| **Simulating network and geolocation conditions** | engineering | 1 | Simulating network and geolocation conditions |
| **Training proprietary AI models with historical design data** | engineering | 1 | Training proprietary AI models with historical design data |
| **Training small open-weight models on production traces** | engineering | 1 | Training small open-weight models on production traces |
| **Unmoderated Usability Testing** | design, product | 1 | Unmoderated Usability Testing |
| **Using local cards as work ledger** | engineering | 1 | Using local cards as work ledger |
| **Utilising a discussion guide for product discovery** | product | 1 | Utilising a discussion guide for product discovery |
| **Utilising a Structured Product Discovery Kit** | product, engineering | 1 | Utilising a Structured Product Discovery Kit |
| **Utilising Claude Skills for Product Lifecycle Management** | product | 1 | Utilising Claude Skills for Product Lifecycle Management |
| **Utilising cloud-based device testing for debugging** | engineering | 1 | Utilising cloud-based device testing for debugging |

## 3. Proposed Removals (164)

These entries will be marked `unpublished` (preserving audit history in PostgreSQL without appearing on the public site). Showing the first 40 below; full list is saved in `data/proposed-consolidation.json`.

| Existing practice | Disciplines | Obs | Reason |
|---|---|---:|---|
| Cutting long recordings into short videos | engineering | 2 | Unrelated to how software is built (sports, marketing, personal tasks, or non-software domain). |
| Designing AI Oversight as a Decision-Making Process | design | 2 | Conceptual design process not specific to software development. |
| Using structured UI information for desktop automation | engineering | 2 | Tool-specific practice with no broader relevance. |
| Adopting a Majestic Monolith architecture | engineering | 1 | Evergreen engineering fundamental or niche technical task rather than a shifting software-building practice. |
| Aggregating slowlog entries for actionable insights | engineering | 1 | Evergreen engineering fundamental or niche technical task rather than a shifting software-building practice. |
| AI-Assisted Lineup Decision Making | product, engineering | 1 | Unrelated to how software is built (sports, marketing, personal tasks, or non-software domain). |
| AI-Driven Outreach to Churned Customers | product | 1 | Unrelated to how software is built (sports, marketing, personal tasks, or non-software domain). |
| AI-Generated Scouting Reports | engineering, product | 1 | Unrelated to how software is built (sports, marketing, personal tasks, or non-software domain). |
| AI-Personalised Shooting Analysis and Practice Plans | engineering, product | 1 | Unrelated to how software is built (sports, marketing, personal tasks, or non-software domain). |
| AI-Powered Job Search Optimisation | product | 1 | Unrelated to how software is built (sports, marketing, personal tasks, or non-software domain). |
| Amending commits with git commit --amend | engineering | 1 | Evergreen engineering fundamental or niche technical task rather than a shifting software-building practice. |
| Applying row-by-row transformations to tables | engineering | 1 | Evergreen engineering fundamental or niche technical task rather than a shifting software-building practice. |
| Automated Export of Graphics from Figma | design, engineering | 1 | Tool-specific practice with no broader relevance. |
| Automated navigation and correction by n1 | engineering | 1 | Single-tool trivia or narrow one-off utility without a transferable team practice. |
| Automate posting to Instagram and Facebook | engineering, product | 1 | Unrelated to how software is built (sports, marketing, personal tasks, or non-software domain). |
| Automatic anomaly detection using baseline learning | engineering | 1 | Basic anomaly detection not specific to emerging software practices. |
| Automating API data collection to Google Sheets | engineering | 1 | Evergreen engineering fundamental or niche technical task rather than a shifting software-building practice. |
| Automating audiobook production with Qwen3-TTS | engineering | 1 | Tool-specific practice with no broader relevance. |
| Automating Bug Fixing with AI | engineering | 1 | Tool-specific practice with no broader relevance. |
| Automating circuit-to-Python program conversion | engineering | 1 | Too specific to a niche task not broadly relevant to software development practices. |
| Automating Daily Lunch Orders | engineering | 1 | Not relevant to software development; focuses on automating lunch orders. |
| Automating ecommerce support ticket triage and response | engineering | 1 | Too specific to ecommerce support without broader applicability. |
| Automating Internal Tool Development with Data Schemas | engineering | 1 | Too specific to internal tool development with data schemas. |
| Automating mod development with AI agents | engineering | 1 | Too specific to mod development for a particular game. |
| Automating Personal Wiki for Task Management | product, engineering | 1 | Focuses on personal task management, not directly relevant to software development. |
| Automating TikTok user data scraping | engineering | 1 | Too specific to TikTok data scraping, not broadly applicable. |
| Automating trivia question generation | engineering | 1 | Focuses on trivia question generation, not directly relevant to software development. |
| Automating user re-engagement emails | product, engineering | 1 | Too specific to user re-engagement emails without broader applicability. |
| Brainstorming and dot voting for target opportunities | product | 1 | Basic brainstorming and voting technique, not specific to software development. |
| Building a custom observability platform | engineering | 1 | Too specific to observability platforms without broader applicability. |
| Building a harness for seat-based plans | engineering | 1 | Too specific to seat-based AI plans without broader applicability. |
| Building a load testing tool for WebSocket connections | engineering | 1 | Too specific to load testing tools for WebSocket connections. |
| Building animated shorts in code | design, engineering | 1 | Too specific to building animated shorts in code without broader applicability. |
| Building an Internal Skills Marketplace | engineering, product | 1 | Too specific to internal skills marketplaces without broader applicability. |
| Building a personal task-management system | engineering | 1 | Focuses on personal task management, not directly relevant to software development. |
| Building autonomous loops for performance optimisation | engineering | 1 | Too specific to autonomous loops for performance optimisation without broader applicability. |
| Building a week-by-week dashboard | engineering | 1 | Too specific to a week-by-week dashboard without broader applicability. |
| Building Distributed Multi-Agent Systems | engineering | 1 | Too specific to distributed multi-agent systems without broader applicability. |
| Building Headless Solutions for Product Teams | product, engineering | 1 | Too specific to headless solutions for product teams without broader applicability. |
| Building Meta-quality systems for PMs | product, engineering | 1 | Too specific to Meta-quality systems for PMs without broader applicability. |
