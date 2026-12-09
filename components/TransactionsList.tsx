'use client'

import Image from 'next/image'
import CategoryIcon from './CategoryIcon'
import { ArrowLeftRight, ArrowRight, Banknote, ChevronDown, GripVertical, Landmark, SlidersHorizontal, Tag, UserRound, Repeat2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Account, CategoryRow, RecurringRule, SplitRow, Transaction } from '@/lib/mylife-data'
import { accountBank, accountOwner } from '@/lib/account-display'
import {categoryRoot,categoryAppearance} from '@/lib/category-display'
import { transferLabel } from '@/lib/transfers'
import './TransactionsList.css'

type CategoryTransactionGroup = {
  id: string
  label: string
  kind: 'expense' | 'income' | 'transfer' | 'adjustment'
  currency: string
  color: string
  category?: CategoryRow
  entries: Array<{ transaction: Transaction; amount: number }>
  totalCents: number
}

function buildCategoryTransactionGroups(transactions: Transaction[], categories: CategoryRow[], allocations: Map<string, SplitRow[]>): CategoryTransactionGroup[] {
  const groups = new Map<string, CategoryTransactionGroup & { entriesById: Map<string, { transaction: Transaction; cents: number }> }>()
  const categoryById = new Map(categories.map(category => [category.id, category]))
  const add = (transaction: Transaction, groupKind: CategoryTransactionGroup['kind'], category: CategoryRow | undefined, cents: number) => {
    if (cents <= 0) return
    const currency = transaction.currency.trim() || 'RON'
    const label = category?.name ?? (groupKind === 'expense' || groupKind === 'income' ? 'Necategorizat' : groupKind === 'transfer' ? 'Transferuri între conturi' : 'Ajustări de sold')
    const id = `${groupKind}:${category?.id ?? label}:${currency}`
    let group = groups.get(id)
    if (!group) {
      group = {
        id, label, kind: groupKind, currency, color: category ? categoryAppearance(category).color : '#8d98a8', category,
        entries: [], totalCents: 0, entriesById: new Map(),
      }
      groups.set(id, group)
    }
    const entry = group.entriesById.get(transaction.id)
    if (entry) entry.cents += cents
    else group.entriesById.set(transaction.id, { transaction, cents })
    group.totalCents += cents
  }

  for (const transaction of transactions) {
    const cents = Math.round(Math.abs(Number(transaction.amount)) * 100)
    if (!Number.isFinite(cents) || cents <= 0) continue
    if (transaction.transaction_type === 'transfer') {
      add(transaction, 'transfer', undefined, cents)
      continue
    }
    if (transaction.transaction_type === 'adjustment') {
      add(transaction, 'adjustment', undefined, cents)
      continue
    }
    if (transaction.transaction_type !== 'expense' && transaction.transaction_type !== 'income') continue

    const kind = transaction.transaction_type
    const splits = allocations.get(transaction.id) ?? []
    if (transaction.is_forecast && transaction.forecast_category_id && !splits.length) {
      const forecastCategory = categoryById.get(transaction.forecast_category_id)
      const root = categoryRoot(forecastCategory?.id ?? null, categories) ?? undefined
      add(transaction, kind, root?.kind === kind ? root : undefined, cents)
      continue
    }

    let allocatedCents = 0
    for (const split of splits) {
      const splitCents = Math.max(0, Math.round(Number(split.amount) * 100))
      if (!Number.isFinite(splitCents) || splitCents === 0) continue
      allocatedCents += splitCents
      const category = split.category_id ? categoryById.get(split.category_id) : undefined
      const root = categoryRoot(category?.id ?? null, categories) ?? undefined
      add(transaction, kind, root?.kind === kind ? root : undefined, splitCents)
    }
    if (allocatedCents < cents) add(transaction, kind, undefined, cents - allocatedCents)
  }

  const rank: Record<CategoryTransactionGroup['kind'], number> = { expense: 0, income: 1, transfer: 2, adjustment: 3 }
  return [...groups.values()]
    .map(({ entriesById, ...group }) => ({ ...group, entries: [...entriesById.values()].map(({ transaction, cents }) => ({ transaction, amount: cents / 100 })) }))
    .sort((a, b) => rank[a.kind] - rank[b.kind] || b.totalCents - a.totalCents || a.label.localeCompare(b.label, 'ro') || a.currency.localeCompare(b.currency))
}

const normalizeSearchText=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[\u2212\u2012\u2013\u2014]/g,'-').toLocaleLowerCase('ro-RO')

function searchRanges(text:string,term:string){
  const normalizedTerm=normalizeSearchText(term).trim()
  if(!normalizedTerm)return []
  let normalized=''
  const positions:number[]=[]
  for(let index=0;index<text.length;index++){
    const part=normalizeSearchText(text[index])
    normalized+=part
    for(let offset=0;offset<part.length;offset++)positions.push(index)
  }
  const ranges:Array<[number,number]>=[]
  let from=0
  while(from<normalized.length){
    const match=normalized.indexOf(normalizedTerm,from)
    if(match<0)break
    ranges.push([positions[match],(positions[match+normalizedTerm.length-1]??positions[match])+1])
    from=match+normalizedTerm.length
  }
  return ranges
}

function HighlightedText({text,term}:{text:string;term?:string}){
  const ranges=term?searchRanges(text,term):[]
  if(!ranges.length)return <>{text}</>
  const parts:React.ReactNode[]=[]
  let cursor=0
  ranges.forEach(([start,end],index)=>{
    if(start>cursor)parts.push(text.slice(cursor,start))
    parts.push(<mark className="transactionSearchHighlight" key={`${start}-${end}-${index}`}>{text.slice(start,end)}</mark>)
    cursor=end
  })
  if(cursor<text.length)parts.push(text.slice(cursor))
  return <>{parts}</>
}

function searchExcerpt(text:string,term:string){
  const range=searchRanges(text,term)[0]
  if(!range)return text
  const start=Math.max(0,range[0]-46)
  const end=Math.min(text.length,range[1]+64)
  return `${start?'…':''}${text.slice(start,end)}${end<text.length?'…':''}`
}

export default function TransactionsList({ accounts, transactions, categories, splits, recurringRules = [], emptyMessage = 'Nu există tranzacții disponibile.', onSelect, focusedId, highlightTerm, contextAccountId, contributionAmounts, showDate = true, reorderMode = false, onMove, groupByCategory = false, groupingResetToken, groupStateKey, onGroupExpansionChange, transactionIdSuffix }: {
  accounts: Account[]
  transactions: Transaction[]
  categories: CategoryRow[]
  splits: SplitRow[]
  recurringRules?: RecurringRule[]
  emptyMessage?: string
  onSelect: (transaction: Transaction) => void
  focusedId?: string
  highlightTerm?: string
  showDate?: boolean
  contextAccountId?: string
  contributionAmounts?: Record<string,number>
  reorderMode?: boolean
  onMove?: (draggedId:string,overId:string)=>void
  groupByCategory?: boolean
  groupingResetToken?: number
  groupStateKey?: string
  onGroupExpansionChange?: (count:number)=>void
  transactionIdSuffix?: string
}) {
  const [draggingId,setDraggingId] = useState<string|null>(null)
  const draggingIdRef = useRef<string|null>(null)
  const beginDrag = (event:React.PointerEvent<HTMLButtonElement>,id:string) => {
    if(!reorderMode||!onMove)return
    event.preventDefault()
    draggingIdRef.current=id
    setDraggingId(id)
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const moveDrag = (event:React.PointerEvent<HTMLButtonElement>,id:string) => {
    if(draggingIdRef.current!==id||!onMove)return
    event.preventDefault()
    const element=document.elementFromPoint(event.clientX,event.clientY)
    const target=element?.closest<HTMLElement>('[data-transaction-id]')
    const overId=target?.dataset.transactionId
    if(overId&&overId!==id)onMove(id,overId)
  }
  const endDrag = (event:React.PointerEvent<HTMLButtonElement>) => {
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId)
    draggingIdRef.current=null
    setDraggingId(null)
  }
  const keyboardMove = (event:React.KeyboardEvent<HTMLButtonElement>,id:string) => {
    if(!onMove)return
    const index=transactions.findIndex(item=>item.id===id)
    if(event.key==='ArrowUp'&&index>0){event.preventDefault();onMove(id,transactions[index-1].id)}
    if(event.key==='ArrowDown'&&index>=0&&index<transactions.length-1){event.preventDefault();onMove(id,transactions[index+1].id)}
  }

  // The bank imports both legs of a household transfer. Keep both source records
  // for reconciliation and account balances, but show only one row in the
  // household feed. In an account-specific feed, keep the mirror only when
  // its paired primary record is not part of the supplied list.
  const visibleTransactions = useMemo(() => {
    const transactionIds = new Set(transactions.map(tx => tx.id))
    return transactions.filter(tx => {
    if (tx.transaction_type !== 'transfer' || (tx.transfer_mirror !== true && tx.transfer_mirror !== 'true')) return true
    return !!contextAccountId && (!tx.transfer_pair_id || !transactionIds.has(tx.transfer_pair_id))
    })
  }, [contextAccountId, transactions])

  const categoriesById = useMemo(() => new Map(categories.map(category => [category.id, category])), [categories])
  const recurringByTransactionId = useMemo(() => new Map(recurringRules.filter(rule=>rule.is_active).map(rule=>[rule.source_transaction_id,rule])), [recurringRules])
  const allocations = useMemo(() => {
    const result = new Map<string, SplitRow[]>()
    for (const split of splits) {
      const rows = result.get(split.transaction_id) ?? []
      rows.push(split)
      result.set(split.transaction_id, rows)
    }
    return result
  }, [splits])
  const categoryGroups = useMemo(() => buildCategoryTransactionGroups(visibleTransactions, categories, allocations), [allocations, categories, visibleTransactions])
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set())
  useEffect(() => { setExpandedGroups(new Set()) }, [groupStateKey, groupingResetToken])
  useEffect(() => {
    if (!groupByCategory) return
    const matching = categoryGroups.filter(group => group.entries.some(({ transaction }) =>
      transaction.id === focusedId || transaction.unseen === true || transaction.unseen === 'true'
    )).map(group => group.id)
    if (!matching.length) return
    setExpandedGroups(current => matching.every(id => current.has(id)) ? current : new Set([...current, ...matching]))
  }, [categoryGroups, focusedId, groupByCategory])
  useEffect(() => { onGroupExpansionChange?.(expandedGroups.size) }, [expandedGroups, onGroupExpansionChange])
  const categoryBadge = (id:string|null) => {
    const category=id?categoriesById.get(id):undefined
    const root=categoryRoot(id,categories)
    return {id:id??'uncategorized',root,label:!id?'Fără categorie':!category?'Categorie indisponibilă':category.parent_id?category.name:null}
  }
  if (groupByCategory && !reorderMode) {
    return <div className="transactionCategoryGroups" aria-label="Tranzacții grupate pe categorii">
      {!categoryGroups.length && <div className="emptyState">{emptyMessage}</div>}
      {categoryGroups.map(group => {
        const expanded = expandedGroups.has(group.id)
        const detailsId = `transaction-category-details-${encodeURIComponent(group.id)}`
        const total = new Intl.NumberFormat('ro-RO', { style: 'currency', currency: group.currency }).format(group.totalCents / 100)
        const sign = group.kind === 'expense' ? '−' : group.kind === 'income' ? '+' : ''
        const groupIcon = group.category ? <CategoryIcon category={group.category} categories={categories}/> : group.kind === 'transfer' ? <ArrowLeftRight size={18} aria-hidden="true"/> : group.kind === 'adjustment' ? <SlidersHorizontal size={18} aria-hidden="true"/> : <Tag size={18} aria-hidden="true"/>
        const groupVerb = group.kind === 'transfer' ? 'transferuri' : group.kind === 'adjustment' ? 'ajustări' : 'tranzacții'
        return <section className={`transactionCategoryGroup ${group.entries.length > 1 ? 'hasMultiple' : ''} ${group.entries.length > 2 ? 'hasThree' : ''} ${expanded ? 'isExpanded' : ''}`} key={group.id} style={{ '--group-accent': group.color } as React.CSSProperties}>
          <span className="transactionCategoryStackLayer" aria-hidden="true"/>
          <span className="transactionCategoryStackLayer second" aria-hidden="true"/>
          <button type="button" className="transactionCategoryGroupHeader" aria-expanded={expanded} aria-controls={detailsId} onClick={() => setExpandedGroups(current => {
            const next = new Set(current)
            if (next.has(group.id)) next.delete(group.id)
            else next.add(group.id)
            return next
          })}>
            <span className="transactionCategoryGroupMain">
              <span className="transactionCategoryGroupIcon">{groupIcon}</span>
              <span className="transactionCategoryGroupLabel"><strong>{group.label}</strong><small>{group.entries.length} {groupVerb} · apasă pentru detalii</small></span>
            </span>
            <span className={`transactionCategoryGroupTotal ${group.kind === 'income' ? 'income' : group.kind === 'expense' ? 'expense' : ''}`}>{sign}{total}<ChevronDown size={17} aria-hidden="true"/></span>
          </button>
          <div className="transactionCategoryGroupDetails" id={detailsId} aria-hidden={!expanded} inert={!expanded}>
            <div className="transactionCategoryGroupDetailsInner">
              <TransactionsList accounts={accounts} transactions={group.entries.map(entry => entry.transaction)} categories={categories} splits={splits} recurringRules={recurringRules} emptyMessage={emptyMessage} onSelect={onSelect} focusedId={focusedId} highlightTerm={highlightTerm} contextAccountId={contextAccountId} contributionAmounts={Object.fromEntries(group.entries.map(entry => [entry.transaction.id, entry.amount]))} showDate={showDate} transactionIdSuffix={encodeURIComponent(group.id)}/>
            </div>
          </div>
        </section>
      })}
    </div>
  }
  return <div className="listPanel transactionList">
    {!visibleTransactions.length && <div className="emptyState">{emptyMessage}</div>}
    {visibleTransactions.map(tx => {
      const resolveAccount = (id: string | null | undefined, record: Transaction['source_account']): Account | null =>
        accounts.find(item => item.id === id) ?? (record ? {
          id: id ?? 'unavailable', account_type: 'unknown', opening_balance: 0,
          currency: tx.currency, credit_limit: null, ...record,
        } : null)
      const account = resolveAccount(tx.account_id, tx.source_account)
      const destination = resolveAccount(tx.transfer_account_id, tx.destination_account)
      const rows = [...(allocations.get(tx.id) ?? [])]
      if(tx.is_forecast&&tx.forecast_category_id&&!rows.length){
        rows.push({id:`forecast-split:${tx.id}`,transaction_id:tx.id,category_id:tx.forecast_category_id,amount:tx.amount})
      }
      const badges = [...new Map(rows.map(split=>{const badge=categoryBadge(split.category_id);return [badge.id,badge] as const})).values()]
      if (tx.transaction_type === 'expense' || tx.transaction_type === 'income') {
        if (!rows.length || rows.reduce((sum, row) => sum + Math.round(Number(row.amount) * 100), 0) < Math.round(Number(tx.amount) * 100)) {
          if (!badges.some(badge=>badge.id==='uncategorized')) badges.push(categoryBadge(null))
        }
      }
      const incoming = tx.transaction_type === 'income' || tx.transaction_type === 'adjustment' || (tx.transaction_type === 'transfer' && !!contextAccountId && tx.transfer_account_id === contextAccountId)
      const outgoing = tx.transaction_type === 'expense' || (tx.transaction_type === 'transfer' && !!contextAccountId && tx.account_id === contextAccountId)
      const displayedAmount = contributionAmounts?.[tx.id] ?? Number(tx.amount)
      const hasAmount = Math.abs(displayedAmount) > 0.000001
      const route = tx.transaction_type === 'transfer' ? transferLabel(tx, accounts) : null
      const title = tx.title?.trim() || route || tx.merchant || tx.description || 'Tranzacție'
      const accountLabel=route||account?.name||'Cont indisponibil'
      const formattedAmount=new Intl.NumberFormat('ro-RO', { style: 'currency', currency: tx.currency.trim() }).format(displayedAmount)
      const amountText=`${hasAmount&&outgoing?'−':hasAmount&&incoming?'+':''}${formattedAmount}`
      const activeHighlight=focusedId===tx.id?highlightTerm?.trim()||'':''
      const visibleMatch=activeHighlight&&(searchRanges(title,activeHighlight).length||searchRanges(accountLabel,activeHighlight).length||searchRanges(amountText,activeHighlight).length)
      const hiddenMatchSource=!visibleMatch&&activeHighlight?[tx.title,tx.merchant,tx.description,destination?.name].find(value=>value&&searchRanges(value,activeHighlight).length):undefined
      const unseen = tx.unseen === true || tx.unseen === 'true'
      const forecast=tx.is_forecast===true
      const recurringRule=recurringByTransactionId.get(tx.id)
      const recurringLabel=recurringRule?.frequency==='weekly'?'Săptămânal':recurringRule?.frequency==='quarterly'?'La 3 luni':'Lunar'
      const row = <button type="button" className={`listRow transactionRow ${route ? 'transactionRow-transfer' : ''} ${unseen ? 'transactionRow-unseen' : ''} ${forecast?'transactionRow-forecast':''} ${focusedId === tx.id ? 'transactionFocused' : ''}`} id={`transaction-${tx.id}${transactionIdSuffix?`-${transactionIdSuffix}`:''}`} data-transaction-id={tx.id} key={tx.id} tabIndex={reorderMode||forecast?-1:0} aria-disabled={reorderMode||forecast||undefined} onClick={event => { if(!reorderMode&&!forecast){ onSelect(tx); if(event.detail>0)event.currentTarget.blur() } }}>
        {route ? <span className="transactionTransferAccounts">
          <AccountIdentity account={account} direction="Din contul"/>
          <ArrowRight className="transactionTransferArrow" size={18} aria-hidden="true"/>
          <AccountIdentity account={destination} direction="În contul"/>
        </span> : <AccountIdentity account={account}/>}
        <div className="transactionRowInfo">
          <strong className="transactionRowTitle"><HighlightedText text={title} term={activeHighlight}/></strong>
          <span className="transactionRowAccount"><HighlightedText text={accountLabel} term={activeHighlight}/></span>
          {hiddenMatchSource&&<span className="transactionSearchSnippet"><span>Potrivire:</span> <HighlightedText text={searchExcerpt(hiddenMatchSource,activeHighlight)} term={activeHighlight}/></span>}
          {((tx.imported_from||tx.enable_banking_transaction_id)||recurringRule||forecast||unseen)&&<span className="transactionStatusBadges">
            {(tx.imported_from||tx.enable_banking_transaction_id)&&<span className="transactionImportedBadge">Importată din {tx.imported_from||'Revolut'}</span>}
            {recurringRule&&<span className="transactionRecurringBadge" title={`Cheltuială recurentă · ${recurringLabel}`}><Repeat2 size={12} aria-hidden="true"/> Recurentă · {recurringLabel}</span>}
            {forecast&&<span className="transactionForecastBadge"><Repeat2 size={12}/> Cheltuială potențială</span>}
            {unseen&&<span className="transactionNewBadge">Nouă · deschide pentru detalii</span>}
          </span>}
          <span className="transactionRowCategories">{badges.length?badges.map(badge=><span className="transactionCategoryBadge" key={badge.id} style={{backgroundColor:badge.root?categoryAppearance(badge.root).color:'#8d98a8'}} title={badge.root?`${badge.root.name}${badge.label?' → '+badge.label:''}`:badge.label??undefined}>{badge.root&&<span className="transactionCategorySymbol" aria-hidden="true"><CategoryIcon category={badge.root}/></span>}<span className="transactionCategoryLabel">{badge.root?.name}{badge.root&&badge.label?' → ':''}{badge.label}</span></span>):tx.transaction_type==='transfer'?'Transfer între conturi':'Ajustare de sold'}</span>
          {showDate&&<span className="transactionRowDate">{new Date(tx.transaction_date).toLocaleDateString('ro-RO', { timeZone: 'Europe/Bucharest' })}</span>}
        </div>
        <strong className={`transactionRowAmount ${hasAmount&&outgoing ? 'transactionRowAmount-outgoing' : hasAmount&&incoming ? 'transactionRowAmount-incoming' : ''}`}>
          <HighlightedText text={amountText} term={activeHighlight}/>
          {contributionAmounts?.[tx.id] !== undefined && Math.round(contributionAmounts[tx.id]*100)!==Math.round(Number(tx.amount)*100) && <small className="transactionContributionTotal">din {new Intl.NumberFormat('ro-RO',{style:'currency',currency:tx.currency.trim()}).format(Number(tx.amount))}</small>}
        </strong>
      </button>
      return reorderMode ? <div className={`transactionReorderItem ${draggingId===tx.id?'dragging':''}`} data-transaction-id={tx.id} key={tx.id}>
        <button type="button" className="transactionDragHandle" aria-label={`Mută ${title}. Folosește drag sau săgețile sus și jos.`} onPointerDown={event=>beginDrag(event,tx.id)} onPointerMove={event=>moveDrag(event,tx.id)} onPointerUp={endDrag} onPointerCancel={endDrag} onKeyDown={event=>keyboardMove(event,tx.id)}>
          <GripVertical size={20} aria-hidden="true"/>
        </button>
        {row}
      </div> : row
    })}
  </div>
}

function AccountIdentity({ account, direction }: { account: Account | null; direction?: string }) {
  const owner = account ? accountOwner(account) : null
  const bank = account ? accountBank(account) : null
  const label = `${direction ? direction + ': ' : ''}${account ? owner?.name + ' · ' + account.name : 'Cont indisponibil'}`
  return <span className="transactionAccountIdentity" role="img" aria-label={label} title={label}>
    <span className="transactionAccountBank">
      {bank?.icon ? <Image src={bank.icon} alt="" width={36} height={36}/> : account?.account_type === 'cash' ? <Banknote size={26}/> : <Landmark size={26}/>}
    </span>
    <span className="transactionAccountOwnerBadge">
      {owner?.photo ? <Image className="transactionAccountPortrait" src={owner.photo} alt="" width={24} height={24}/> : <UserRound size={14}/>}
    </span>
  </span>
}
