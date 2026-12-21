import {
  ArrowDownUp,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  FolderPlus,
  ListPlus,
  Search,
  Star,
  Tags,
} from "lucide-react";
import { acCountTone, displayTag, formatNumber, ratingTone } from "../lib/stats";
import { openProblem, problemKey } from "../lib/codeforces";
import RatingRange from "./RatingRange";
import ProblemNoteButton from "./ProblemNoteButton";
import ProblemListsControl from "./ProblemListsControl";
import { useState } from "react";

const statusOptions = [
  { id: "all", label: "全部题目" },
  { id: "unsolved", label: "未通过" },
  { id: "solved", label: "已通过" },
  { id: "favorite", label: "已收藏" },
];

function ProblemRow({ problem, stats, isFavorite, isPlanned, onToggleFavorite, onAddToPlan, onOpenNote, onOpenProblemLists, showTags }) {
  const key = problemKey(problem);
  const solved = Boolean(stats?.accepted);
  return (
    <div className="problem-row" role="row">
      <div className="problem-row-actions">
        <button
          type="button"
          className={`favorite-button ${isFavorite ? "is-active" : ""}`}
          aria-label={isFavorite ? "取消收藏" : "收藏题目"}
          onClick={() => onToggleFavorite(key)}
        >
          <Star size={15} fill={isFavorite ? "currentColor" : "none"} />
        </button>
        <button
          type="button"
          className={`plan-button ${isPlanned ? "is-active" : ""}`}
          aria-label={isPlanned ? "已在计划题单" : "加入计划题单"}
          title={isPlanned ? "已在计划题单" : "加入计划题单"}
          disabled={isPlanned}
          onClick={() => onAddToPlan(key)}
        >
          {isPlanned ? <Check size={15} /> : <ListPlus size={15} />}
        </button>
        <ProblemNoteButton problem={problem} onOpenNote={onOpenNote} />
      </div>
      <button type="button" className="problem-id" onClick={() => openProblem(problem)}>
        {problem.contestId}
        {problem.index}
      </button>
      <div className="problem-name-cell">
        <button type="button" className="problem-name" onClick={() => openProblem(problem)}>
          <span>{problem.name}</span>
          <ArrowUpRight size={14} />
        </button>
        <button type="button" className="problem-list-row-button" title="收录到自建题单" aria-label={`收录 ${key} 到自建题单`} onClick={() => onOpenProblemLists(problem)}><FolderPlus size={15} /></button>
      </div>
      <div>
        <span className={`rating rating--${ratingTone(problem.rating)}`}>
          {problem.rating || "—"}
        </span>
      </div>
      {showTags ? (
        <div
          className="tag-stack"
          title={(problem.tags || []).map((tag) => displayTag(tag)).join(" · ")}
        >
          {(problem.tags || []).slice(0, 1).map((tag) => (
            <span className="table-tag table-tag--primary" key={tag}>
              {displayTag(tag)}
            </span>
          ))}
          {(problem.tags || []).length > 1 ? (
            <span className="table-tag table-tag--more">+{problem.tags.length - 1}</span>
          ) : null}
        </div>
      ) : null}
      <div className={`solve-state ${solved ? "is-solved" : ""}`}>
        <span>{solved ? <Check size={12} /> : null}</span>
        {solved ? "已通过" : stats?.attempts ? "尝试过" : "未通过"}
      </div>
      <div className={`solve-count ac-count ac-count--${acCountTone(stats?.accepted)}`}>
        <strong>{stats?.accepted || 0}</strong>
        <span>次</span>
      </div>
    </div>
  );
}

export default function ProblemWorkspace({
  problems,
  allProblems,
  problemLists = [],
  selectedProblemListId = "",
  onSelectProblemList,
  onProblemListsChange,
  totalFiltered,
  submissionMap,
  favorites,
  plannedKeys,
  onToggleFavorite,
  onOpenNote,
  onAddToPlan,
  search,
  onSearchChange,
  ratingRange,
  onRatingRangeChange,
  statusFilter,
  onStatusChange,
  sort,
  onSortChange,
  page,
  totalPages,
  onPageChange,
  selectedTagLabel,
  showTags,
  onToggleTags,
}) {
  const [listProblem, setListProblem] = useState(null);
  return (
    <main className="problem-workspace">
      <div className="workspace-topline">
        <div className="workspace-heading">
          <span className="workspace-kicker">当前题单</span>
          <h2 data-i18n-preserve={selectedProblemListId ? "" : undefined}>{selectedTagLabel}</h2>
        </div>
        <div className="workspace-topline__lists">
          <ProblemListsControl lists={problemLists} selectedId={selectedProblemListId} onSelect={onSelectProblemList} onChange={onProblemListsChange} problem={listProblem} allProblems={allProblems} onCloseProblem={() => setListProblem(null)} />
          <span className="result-count">
            <strong>{formatNumber(totalFiltered)}</strong> 道匹配题目
          </span>
        </div>
      </div>

      <div className="filter-row">
        <label className="search-box">
          <Search size={16} />
          <input
            id="problem-search"
            data-command-search
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="搜索题号、题名或标签"
          />
          <kbd>Ctrl K</kbd>
        </label>
        <RatingRange value={ratingRange} onChange={onRatingRangeChange} />
      </div>

      <div className="status-row">
        <div className="status-tabs" role="tablist">
          {statusOptions.map((option) => (
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === option.id}
              key={option.id}
              className={statusFilter === option.id ? "is-active" : ""}
              onClick={() => onStatusChange(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="problem-toolbar-actions">
          <button
            type="button"
            className={`tag-visibility-toggle ${showTags ? "" : "is-hidden"}`}
            aria-pressed={!showTags}
            title="仅隐藏题目列表中的算法标签，Rating 始终显示"
            onClick={onToggleTags}
          >
            {showTags ? <EyeOff size={14} /> : <Tags size={14} />}
            {showTags ? "隐藏标签" : "显示标签"}
          </button>
          <label className="sort-control">
            <ArrowDownUp size={14} />
            <select value={sort} onChange={(event) => onSortChange(event.target.value)}>
              <option value="ratingAsc">Rating 从低到高</option>
              <option value="ratingDesc">Rating 从高到低</option>
              <option value="newest">题号从新到旧</option>
              <option value="mostSolved">重复 AC 优先</option>
            </select>
          </label>
        </div>
      </div>

      <div className={`problem-table ${showTags ? "" : "problem-table--tags-hidden"}`} role="table" aria-label="Codeforces 题目列表">
        <div className="problem-table__header" role="row">
          <span />
          <span>题号</span>
          <span>题目</span>
          <span>Rating</span>
          {showTags ? <span>标签</span> : null}
          <span>状态</span>
          <span>通过次数</span>
        </div>
        <div className="problem-table__body">
          {problems.length ? (
            problems.map((problem) => (
              <ProblemRow
                key={problemKey(problem)}
                problem={problem}
                stats={submissionMap.get(problemKey(problem))}
                isFavorite={favorites.has(problemKey(problem))}
                isPlanned={plannedKeys.has(problemKey(problem))}
                onToggleFavorite={onToggleFavorite}
                onOpenNote={onOpenNote}
                onAddToPlan={onAddToPlan}
                onOpenProblemLists={setListProblem}
                showTags={showTags}
              />
            ))
          ) : (
            <div className="empty-state">
              <Search size={25} />
              <strong>{selectedProblemListId ? "这份题单没有匹配的题目" : "没有找到匹配的题目"}</strong>
              <span>{selectedProblemListId ? "切换到全部题目，点击题目旁的题单按钮收录；也可调整筛选条件。" : "试试调整 Rating、状态或搜索关键词"}</span>
            </div>
          )}
        </div>
      </div>

      <footer className="table-footer">
        <span>
          第 {totalPages ? page : 0} / {totalPages} 页
        </span>
        <div className="pagination">
          <button
            type="button"
            aria-label="上一页"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <span>{page}</span>
          <button
            type="button"
            aria-label="下一页"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </footer>
    </main>
  );
}
