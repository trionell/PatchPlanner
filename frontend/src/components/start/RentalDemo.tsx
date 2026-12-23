import { useState } from 'react'
import { DAY_FACTORS, formatSum, lineSum, orderTotal, RENTAL } from '../../lib/startPage'

export function RentalDemo() {
  const [days, setDays] = useState(3)
  const length = `${days} ${days === 1 ? 'day' : 'days'}`
  return (
    <div className="sp-panel">
      <div className="sp-panel-head">
        <div>
          <h3>Rental order</h3>
          <small>Example prices in SEK, ex VAT</small>
        </div>
        <div className="sp-step">
          <button aria-label="One day less" disabled={days === 1} onClick={() => setDays(days - 1)} type="button">−</button>
          <b role="status">{length}</b>
          <button aria-label="One day more" disabled={days === DAY_FACTORS.length} onClick={() => setDays(days + 1)} type="button">+</button>
        </div>
      </div>
      <table className="sp-order">
        <thead>
          <tr>
            <th>Item</th>
            <th className="sp-num">Qty</th>
            <th className="sp-num">Per day</th>
            <th className="sp-num">Sum</th>
          </tr>
        </thead>
        <tbody>
          {RENTAL.map((line) => (
            <tr className={line.stock == null ? undefined : 'sp-over'} key={line.item}>
              <td>
                {line.item}
                {line.stock != null && <span>The supplier has {line.stock}</span>}
              </td>
              <td className="sp-num">{line.quantity}</td>
              <td className="sp-num">{line.dayPrice}</td>
              <td className="sp-num">{formatSum(lineSum(line, days))}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3}>Total for {length}</td>
            <td className="sp-num">{formatSum(orderTotal(days))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
